const assert = require('node:assert/strict');
const { describe, it } = require('node:test');

const { buildCall, CallError, explainFailure, failureFrom } = require('../dist-test/requests.js');

const scope = {
	organizationId: 'org-1',
	workspaceId: 'ws-1',
	executionId: '4821',
};

function call(overrides = {}) {
	return buildCall({
		resource: 'text',
		operation: 'anonymize',
		sessionId: '',
		text: 'Maria lives in Barcelona',
		...scope,
		...overrides,
	});
}

describe('buildCall', () => {
	it('anonymizes text with the execution id when the session is empty', () => {
		const anonymize = call();
		const restore = call({ operation: 'restore', payload: '[PERSON_1] lives in [CITY_1]', text: undefined });
		assert.equal(anonymize.url, 'https://api.maskdoor.com/v1/pii/anonymize');
		assert.deepEqual(anonymize.body, {
			text: 'Maria lives in Barcelona',
			tenant_id: 'org-1',
			workspace_id: 'ws-1',
			session_id: '4821',
		});
		assert.equal(restore.body.session_id, '4821');
		assert.equal(restore.url, 'https://api.maskdoor.com/v1/pii/deanonymize');
		assert.equal(restore.body.sanitized_payload, '[PERSON_1] lives in [CITY_1]');
		assert.equal('json_payload' in anonymize.body, false);
		assert.equal('x-api-key' in lowerKeys(anonymize.headers), false);
		assert.equal('authorization' in lowerKeys(anonymize.headers), false);
	});

	it('sends a language hint only when one is set', () => {
		assert.equal('language_hint' in call().body, false);
		assert.equal(call({ languageHint: ' ca ' }).body.language_hint, 'ca');
	});

	it('rejects an empty organization before a request exists', () => {
		assert.throws(() => call({ organizationId: '  ' }), (error) => {
			assert.ok(error instanceof CallError);
			assert.equal(error.message, 'Organization ID is empty.');
			return true;
		});
	});

	it('accepts a JSON object or array and rejects a string or a number', () => {
		const objectCall = call({
			resource: 'json',
			jsonPayload: '{"email":"maria@example.com"}',
			text: undefined,
		});
		assert.deepEqual(objectCall.body.json_payload, { email: 'maria@example.com' });
		assert.equal('text' in objectCall.body, false);
		const arrayCall = call({ resource: 'json', jsonPayload: ['maria'], text: undefined });
		assert.deepEqual(arrayCall.body.json_payload, ['maria']);
		assert.throws(() => call({ resource: 'json', jsonPayload: '"maria"', text: undefined }), CallError);
		assert.throws(() => call({ resource: 'json', jsonPayload: '12', text: undefined }), CallError);
	});

	it('restores JSON as an object', () => {
		const restore = call({
			resource: 'json',
			operation: 'restore',
			payload: '{"name":"[PERSON_1]"}',
			text: undefined,
		});
		assert.deepEqual(restore.body.sanitized_payload, { name: '[PERSON_1]' });
	});

	it('completes chat with the original message and no tenant field', () => {
		const chat = call({
			resource: 'chat',
			operation: 'complete',
			model: 'gpt-4o',
			system: 'Be brief',
			prompt: 'Email maria@example.com',
			text: undefined,
			sessionId: '   ',
		});
		assert.equal(chat.url, 'https://api.maskdoor.com/v1/proxy/chat/completions');
		assert.deepEqual(chat.body, {
			model: 'gpt-4o',
			messages: [
				{ role: 'system', content: 'Be brief' },
				{ role: 'user', content: 'Email maria@example.com' },
			],
		});
		assert.equal(chat.headers['X-Muteproxy-Workspace'], 'ws-1');
		assert.equal(chat.headers['X-Muteproxy-Session'], '4821');
		assert.equal('X-Muteproxy-Tenant' in chat.headers, false);
		assert.equal('tenant_id' in chat.body, false);
		assert.equal(chat.url.includes('/v1/pii/'), false);
	});

	it('omits a blank system message', () => {
		const chat = call({
			resource: 'chat',
			operation: 'complete',
			model: 'gpt-4o',
			system: '  ',
			prompt: 'Hello',
			text: undefined,
		});
		assert.deepEqual(chat.body.messages, [{ role: 'user', content: 'Hello' }]);
	});

	it('rejects an empty message before a request exists', () => {
		assert.throws(
			() => call({ resource: 'chat', operation: 'complete', model: 'gpt-4o', prompt: ' ', text: undefined }),
			(error) => {
				assert.ok(error instanceof CallError);
				assert.equal(error.message, 'Message is empty.');
				return true;
			},
		);
	});
});

describe('explainFailure', () => {
	it('maps known API details and drops anything else', () => {
		assert.equal(explainFailure(404, 'session not found'), 'MaskDoor: session not found.');
		assert.equal(explainFailure(404, 'workspace not found'), 'MaskDoor: workspace not found.');
		assert.equal(explainFailure(403, 'tenant mismatch'), 'MaskDoor: tenant mismatch.');
		assert.equal(explainFailure(422, 'session is invalid'), 'MaskDoor: session is invalid.');
		assert.equal(explainFailure(403, 'text page limit reached'), 'MaskDoor: text page limit reached.');
		assert.equal(explainFailure(403, 'ocr page limit reached'), 'MaskDoor: ocr page limit reached.');
		assert.equal(
			explainFailure(422, 'provider key is not configured'),
			'MaskDoor: provider key is not configured.',
		);
		assert.equal(explainFailure(401, 'session not found'), 'MaskDoor rejected the API key.');
		assert.equal(explainFailure(402, ''), 'The MaskDoor plan does not cover this call.');
		assert.equal(explainFailure(0, ''), 'MaskDoor could not be reached.');
		const sentinel = 'CUSTOMER_SENTINEL maria@example.com';
		assert.equal(explainFailure(500, sentinel).includes('CUSTOMER_SENTINEL'), false);
		assert.equal(explainFailure(500, sentinel.repeat(20)).includes('CUSTOMER_SENTINEL'), false);
	});

	it('reads the status and the detail field, not the message', () => {
		const failure = failureFrom({
			message: 'failed for CUSTOMER_SENTINEL',
			response: {
				status: 404,
				body: { detail: 'session not found' },
			},
		});
		assert.deepEqual(failure, { status: 404, detail: 'session not found' });
		assert.equal(explainFailure(failure.status, failure.detail).includes('CUSTOMER_SENTINEL'), false);
		const stringBody = failureFrom({
			httpCode: '422',
			response: { body: '{"detail":"session is invalid"}' },
		});
		assert.deepEqual(stringBody, { status: 422, detail: 'session is invalid' });
	});
});

function lowerKeys(headers) {
	return Object.fromEntries(Object.entries(headers).map(([key, value]) => [key.toLowerCase(), value]));
}
