// Programmatic on purpose: the session falls back to the execution id,
// the output item does not keep the input JSON, and errors omit the request body.
// Version 1 fields stay. A breaking change appends a typeVersion and branches on it.

import type {
	GenericValue,
	IDataObject,
	IExecuteFunctions,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
} from 'n8n-workflow';
import { NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';

import { buildCall, CallError, explainFailure, failureFrom, type CallInput } from './requests';

const sessionField = {
	displayName: 'Session',
	name: 'sessionId',
	type: 'string' as const,
	default: '',
	description:
		'Leave empty to use this execution ID. The map lasts one hour on the MaskDoor server and is shared by every node that leaves this empty.',
};

export class Maskdoor implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'MaskDoor',
		name: 'maskdoor',
		icon: { light: 'file:maskdoor.svg', dark: 'file:maskdoor.dark.svg' },
		group: ['transform'],
		version: [1],
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description: 'Tokenize customer data on the way to the model and restore it when your systems write back.',
		defaults: {
			name: 'MaskDoor',
		},
		usableAsTool: true,
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [
			{
				name: 'maskdoorApi',
				required: true,
			},
		],
		properties: [
			{
				displayName: 'Resource',
				name: 'resource',
				type: 'options',
				noDataExpression: true,
				options: [
					{ name: 'Text', value: 'text', description: 'A string of customer text' },
					{ name: 'JSON', value: 'json', description: 'A JSON object or array' },
					{ name: 'Chat', value: 'chat', description: 'One completion through the MaskDoor proxy' },
				],
				default: 'text',
			},
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['text'] } },
				options: [
					{
						name: 'Anonymize',
						value: 'anonymize',
						action: 'Anonymize text',
						description: 'Replace personal data with tokens. The map stays on the MaskDoor server for one hour.',
					},
					{
						name: 'Restore',
						value: 'restore',
						action: 'Restore text',
						description:
							'Replace tokens with the original values. Those values are written to this item and can appear in the n8n execution log.',
					},
				],
				default: 'anonymize',
			},
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['json'] } },
				options: [
					{
						name: 'Anonymize',
						value: 'anonymize',
						action: 'Anonymize JSON',
						description: 'Replace personal data with tokens. The map stays on the MaskDoor server for one hour.',
					},
					{
						name: 'Restore',
						value: 'restore',
						action: 'Restore JSON',
						description:
							'Replace tokens with the original values. Those values are written to this item and can appear in the n8n execution log.',
					},
				],
				default: 'anonymize',
			},
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['chat'] } },
				options: [
					{
						name: 'Complete',
						value: 'complete',
						action: 'Complete a chat',
						description:
							'Send the original text. The proxy tokenizes the messages and restores the reply. Do not run Anonymize on that text first.',
					},
				],
				default: 'complete',
			},
			sessionField,
			{
				displayName: 'Text',
				name: 'text',
				type: 'string',
				typeOptions: { rows: 4 },
				required: true,
				default: '',
				displayOptions: { show: { resource: ['text'], operation: ['anonymize'] } },
				description: 'Customer text. A later model step should receive the tokens this returns.',
			},
			{
				displayName: 'JSON',
				name: 'jsonPayload',
				type: 'json',
				required: true,
				default: '',
				displayOptions: { show: { resource: ['json'], operation: ['anonymize'] } },
				description: 'A JSON object or array. A later model step should receive the tokens this returns.',
			},
			{
				displayName: 'Payload',
				name: 'payload',
				type: 'string',
				typeOptions: { rows: 4 },
				required: true,
				default: '',
				displayOptions: { show: { resource: ['text'], operation: ['restore'] } },
				description:
					'Tokens from an earlier Anonymize in this session. The original values are written to this item and can appear in the n8n execution log.',
			},
			{
				displayName: 'Payload',
				name: 'payload',
				type: 'json',
				required: true,
				default: '',
				displayOptions: { show: { resource: ['json'], operation: ['restore'] } },
				description:
					'Tokens from an earlier Anonymize in this session. The original values are written to this item and can appear in the n8n execution log.',
			},
			{
				displayName: 'Language Hint',
				name: 'languageHint',
				type: 'string',
				default: '',
				displayOptions: { show: { resource: ['text', 'json'], operation: ['anonymize'] } },
				description: 'Optional language code. Leave empty to let MaskDoor decide.',
			},
			{
				displayName: 'Model',
				name: 'model',
				type: 'string',
				required: true,
				default: '',
				placeholder: 'gpt-4o',
				displayOptions: { show: { resource: ['chat'], operation: ['complete'] } },
				description: 'Model name configured for this workspace',
			},
			{
				displayName: 'System Message',
				name: 'system',
				type: 'string',
				typeOptions: { rows: 2 },
				default: '',
				displayOptions: { show: { resource: ['chat'], operation: ['complete'] } },
				description: 'Optional system message. Leave empty to send only the user message.',
			},
			{
				displayName: 'Message',
				name: 'prompt',
				type: 'string',
				typeOptions: { rows: 4 },
				required: true,
				default: '',
				displayOptions: { show: { resource: ['chat'], operation: ['complete'] } },
				description:
					'Original text. Complete Chat tokenizes it and restores the reply. Do not run Anonymize on this text first.',
			},
		],
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const credentials = await this.getCredentials('maskdoorApi');
		const organizationId = asString(credentials.organizationId);
		const workspaceId = asString(credentials.workspaceId);
		const executionId = this.getExecutionId();
		const returnData: INodeExecutionData[] = [];

		for (let itemIndex = 0; itemIndex < items.length; itemIndex++) {
			try {
				const call = buildCall(
					inputFor(this, itemIndex, organizationId, workspaceId, executionId),
				);
				const response: unknown = await this.helpers.httpRequestWithAuthentication.call(this, 'maskdoorApi', {
					method: call.method,
					url: call.url,
					headers: call.headers,
					body: call.body,
					json: true,
				});
				returnData.push({ json: itemJson(response), pairedItem: { item: itemIndex } });
			} catch (error) {
				if (this.continueOnFail()) {
					const message = safeMessage(error);
					returnData.push({
						json: { message, description: message },
						pairedItem: { item: itemIndex },
					});
					continue;
				}
				throw new NodeOperationError(this.getNode(), safeMessage(error), { itemIndex });
			}
		}

		return [returnData];
	}
}

function inputFor(
	ctx: IExecuteFunctions,
	itemIndex: number,
	organizationId: string,
	workspaceId: string,
	executionId: string,
): CallInput {
	const resource = asString(ctx.getNodeParameter('resource', itemIndex));
	const operation = asString(ctx.getNodeParameter('operation', itemIndex));
	const input: CallInput = {
		resource,
		operation,
		organizationId,
		workspaceId,
		sessionId: asString(ctx.getNodeParameter('sessionId', itemIndex, '')),
		executionId,
	};
	if (resource === 'text' && operation === 'anonymize') {
		input.text = asString(ctx.getNodeParameter('text', itemIndex));
		input.languageHint = asString(ctx.getNodeParameter('languageHint', itemIndex, ''));
	} else if (resource === 'json' && operation === 'anonymize') {
		input.jsonPayload = ctx.getNodeParameter('jsonPayload', itemIndex);
		input.languageHint = asString(ctx.getNodeParameter('languageHint', itemIndex, ''));
	} else if ((resource === 'text' || resource === 'json') && operation === 'restore') {
		input.payload = ctx.getNodeParameter('payload', itemIndex);
	} else if (resource === 'chat' && operation === 'complete') {
		input.model = asString(ctx.getNodeParameter('model', itemIndex));
		input.system = asString(ctx.getNodeParameter('system', itemIndex, ''));
		input.prompt = asString(ctx.getNodeParameter('prompt', itemIndex));
	}
	return input;
}

function itemJson(response: unknown): IDataObject {
	if (response !== null && typeof response === 'object' && !Array.isArray(response)) {
		return response as IDataObject;
	}
	return { result: response as GenericValue };
}

function safeMessage(error: unknown): string {
	if (error instanceof CallError) return error.message;
	const failure = failureFrom(error);
	return explainFailure(failure.status, failure.detail);
}

function asString(value: unknown): string {
	if (typeof value === 'string') return value;
	if (typeof value === 'number' || typeof value === 'boolean') return String(value);
	return '';
}
