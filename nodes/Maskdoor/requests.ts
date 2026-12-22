// The session map lives on the MaskDoor server for one hour.
// This module does not store mappings and does not check the session grammar.

export const API_ORIGIN = 'https://api.maskdoor.com';

const KNOWN_DETAILS = new Set([
	'session not found',
	'workspace not found',
	'tenant mismatch',
	'session is invalid',
	'text page limit reached',
	'ocr page limit reached',
	'provider key is not configured',
]);

export class CallError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'CallError';
	}
}

export interface CallInput {
	resource: string;
	operation: string;
	organizationId: string;
	workspaceId: string;
	sessionId: string;
	executionId: string;
	text?: string;
	jsonPayload?: unknown;
	payload?: unknown;
	languageHint?: string;
	model?: string;
	system?: string;
	prompt?: string;
}

export interface MaskdoorCall {
	method: 'POST';
	url: string;
	headers: Record<string, string>;
	body: Record<string, unknown>;
}

export function buildCall(input: CallInput): MaskdoorCall {
	const organizationId = requiredId(input.organizationId, 'Organization ID');
	const workspaceId = requiredId(input.workspaceId, 'Workspace ID');
	const sessionId = blank(input.sessionId) ? requiredId(input.executionId, 'Execution ID') : input.sessionId.trim();
	const key = `${input.resource}:${input.operation}`;

	if (key === 'text:anonymize') {
		return post(
			'/v1/pii/anonymize',
			withScope(
				{ text: requiredText(input.text, 'Text') },
				organizationId,
				workspaceId,
				sessionId,
				input.languageHint,
			),
		);
	}
	if (key === 'json:anonymize') {
		return post(
			'/v1/pii/anonymize',
			withScope(
				{ json_payload: jsonValue(input.jsonPayload, 'JSON') },
				organizationId,
				workspaceId,
				sessionId,
				input.languageHint,
			),
		);
	}
	if (key === 'text:restore') {
		return post(
			'/v1/pii/deanonymize',
			withScope(
				{ sanitized_payload: requiredText(asText(input.payload), 'Payload') },
				organizationId,
				workspaceId,
				sessionId,
			),
		);
	}
	if (key === 'json:restore') {
		return post(
			'/v1/pii/deanonymize',
			withScope(
				{ sanitized_payload: jsonValue(input.payload, 'Payload') },
				organizationId,
				workspaceId,
				sessionId,
			),
		);
	}
	if (key === 'chat:complete') {
		const messages: Array<{ role: string; content: string }> = [];
		const system = input.system ?? '';
		if (!blank(system)) {
			messages.push({ role: 'system', content: system });
		}
		messages.push({ role: 'user', content: requiredText(input.prompt, 'Message') });
		return {
			method: 'POST',
			url: `${API_ORIGIN}/v1/proxy/chat/completions`,
			headers: {
				'Content-Type': 'application/json',
				'X-Muteproxy-Workspace': workspaceId,
				'X-Muteproxy-Session': sessionId,
			},
			body: {
				model: requiredText(input.model, 'Model'),
				messages,
			},
		};
	}
	throw new CallError('Unknown MaskDoor operation.');
}

export function explainFailure(status: number, detail: string): string {
	const text = detail.trim();
	if (status === 401) return 'MaskDoor rejected the API key.';
	if (status === 0) return 'MaskDoor could not be reached.';
	if (KNOWN_DETAILS.has(text)) return `MaskDoor: ${text}.`;
	if (status === 402) return 'The MaskDoor plan does not cover this call.';
	if (status === 403) return 'MaskDoor refused this workspace.';
	if (status === 404) return 'MaskDoor could not find that resource.';
	return `MaskDoor returned status ${status}.`;
}

export function failureFrom(error: unknown): { status: number; detail: string } {
	const record = nested(error);
	if (!record) return { status: 0, detail: '' };
	return { status: readStatus(record), detail: readDetail(record) };
}

function post(path: string, body: Record<string, unknown>): MaskdoorCall {
	return {
		method: 'POST',
		url: `${API_ORIGIN}${path}`,
		headers: { 'Content-Type': 'application/json' },
		body,
	};
}

function withScope(
	payload: Record<string, unknown>,
	organizationId: string,
	workspaceId: string,
	sessionId: string,
	languageHint?: string,
): Record<string, unknown> {
	const body: Record<string, unknown> = {
		...payload,
		tenant_id: organizationId,
		workspace_id: workspaceId,
		session_id: sessionId,
	};
	const hint = (languageHint ?? '').trim();
	if (hint !== '') body.language_hint = hint;
	return body;
}

function jsonValue(value: unknown, label: string): Record<string, unknown> | unknown[] {
	let parsed = value;
	if (typeof value === 'string') {
		if (blank(value)) throw new CallError(`${label} is empty.`);
		parsed = parseJson(value);
		if (parsed === undefined) throw new CallError(`${label} must be an object or an array.`);
	}
	if (Array.isArray(parsed)) return parsed;
	if (parsed !== null && typeof parsed === 'object') return parsed as Record<string, unknown>;
	throw new CallError(`${label} must be an object or an array.`);
}

function parseJson(value: string): unknown {
	try {
		return JSON.parse(value) as unknown;
	} catch {
		return undefined;
	}
}

function requiredText(value: string | undefined, label: string): string {
	if (value === undefined || blank(value)) throw new CallError(`${label} is empty.`);
	return value;
}

function requiredId(value: string | undefined, label: string): string {
	if (value === undefined || blank(value)) throw new CallError(`${label} is empty.`);
	return value.trim();
}

function asText(value: unknown): string {
	return typeof value === 'string' ? value : '';
}

function blank(value: string): boolean {
	return value.trim() === '';
}

function readStatus(record: Record<string, unknown>): number {
	const direct = numberStatus(record);
	if (direct !== undefined) return direct;
	const response = nested(record.response);
	if (!response) return 0;
	return numberStatus(response) ?? 0;
}

function numberStatus(record: Record<string, unknown>): number | undefined {
	for (const key of ['statusCode', 'status', 'httpCode']) {
		const value = record[key];
		if (typeof value === 'number' && Number.isFinite(value)) return value;
		if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) {
			return Number(value);
		}
	}
	return undefined;
}

function readDetail(record: Record<string, unknown>): string {
	const response = nested(record.response);
	const candidates = [response?.body, response?.data, record.body, record.error, record];
	for (const candidate of candidates) {
		const detail = detailText(candidate);
		if (detail !== '') return detail;
	}
	return '';
}

function detailText(value: unknown): string {
	if (typeof value === 'string') {
		const parsed = parseJsonObject(value);
		return parsed ? detailText(parsed) : '';
	}
	const record = nested(value);
	if (!record) return '';
	return typeof record.detail === 'string' ? record.detail : '';
}

function parseJsonObject(value: string): Record<string, unknown> | undefined {
	const text = value.trim();
	if (!text.startsWith('{')) return undefined;
	try {
		const parsed = JSON.parse(text) as unknown;
		const record = nested(parsed);
		return record;
	} catch {
		return undefined;
	}
}

function nested(value: unknown): Record<string, unknown> | undefined {
	if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
		return value as Record<string, unknown>;
	}
	return undefined;
}
