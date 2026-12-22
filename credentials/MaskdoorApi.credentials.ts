import type {
	IAuthenticateGeneric,
	Icon,
	ICredentialTestRequest,
	ICredentialType,
	INodeProperties,
} from 'n8n-workflow';

import { API_ORIGIN } from '../nodes/Maskdoor/requests';

export class MaskdoorApi implements ICredentialType {
	name = 'maskdoorApi';

	displayName = 'MaskDoor API';

	icon: Icon = {
		light: 'file:../nodes/Maskdoor/maskdoor.svg',
		dark: 'file:../nodes/Maskdoor/maskdoor.dark.svg',
	};

	documentationUrl = 'https://docs.maskdoor.com/automations/n8n-and-make';

	properties: INodeProperties[] = [
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			required: true,
			default: '',
			description: 'Workspace key from the MaskDoor panel. A key sees one organization and one workspace.',
		},
		{
			displayName: 'Organization ID',
			name: 'organizationId',
			type: 'string',
			required: true,
			default: '',
			description: 'Organization this key belongs to.',
		},
		{
			displayName: 'Workspace ID',
			name: 'workspaceId',
			type: 'string',
			required: true,
			default: '',
			description: 'Workspace this key belongs to.',
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				'x-api-key': '={{$credentials.apiKey}}',
			},
		},
	};

	test: ICredentialTestRequest = {
		request: {
			baseURL: API_ORIGIN,
			url: '/v1/pii/anonymize',
			method: 'POST',
			json: true,
			body: {
				text: 'ok',
				tenant_id: '={{$credentials.organizationId}}',
				workspace_id: '={{$credentials.workspaceId}}',
				session_id: 'n8n-credential-test',
			},
		},
	};
}
