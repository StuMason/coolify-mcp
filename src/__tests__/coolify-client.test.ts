import { jest, describe, it, expect, beforeEach } from '@jest/globals';
import {
  CoolifyApiError,
  CoolifyClient,
  errorHint,
  DOCTOR_POINTER,
  redirectError,
  isRunningStatus,
} from '../lib/coolify-client.js';
import type { ServiceType, CreateServiceRequest, EnvironmentVariable } from '../types/coolify.js';

// Helper to create mock response
function mockResponse(
  data: unknown,
  ok = true,
  status = 200,
  contentType = 'application/json',
): Response {
  const body = contentType.includes('application/json') ? JSON.stringify(data) : String(data);
  return {
    ok,
    status,
    statusText: ok ? 'OK' : 'Error',
    headers: new Headers({ 'Content-Type': contentType }),
    text: async () => body,
  } as Response;
}

const mockFetch = jest.fn<typeof fetch>();

describe('CoolifyClient', () => {
  let client: CoolifyClient;

  const mockServers = [
    {
      id: 1,
      uuid: 'test-uuid',
      name: 'test-server',
      ip: '192.168.1.1',
      user: 'root',
      port: 22,
      status: 'running',
      is_reachable: true,
      created_at: '2024-01-01',
      updated_at: '2024-01-01',
    },
  ];

  const mockServerInfo = {
    id: 1,
    uuid: 'test-uuid',
    name: 'test-server',
    ip: '192.168.1.1',
    user: 'root',
    port: 22,
    created_at: '2024-01-01',
    updated_at: '2024-01-01',
  };

  const mockServerResources = [
    {
      id: 1,
      uuid: 'resource-uuid',
      name: 'test-app',
      type: 'application',
      status: 'running',
      created_at: '2024-01-01',
      updated_at: '2024-01-01',
    },
  ];

  const mockService = {
    id: 1,
    uuid: 'test-uuid',
    name: 'test-service',
    type: 'code-server' as ServiceType,
    status: 'running',
    domains: ['test.example.com'],
    created_at: '2024-01-01',
    updated_at: '2024-01-01',
  };

  const mockApplication = {
    id: 1,
    uuid: 'app-uuid',
    name: 'test-app',
    status: 'running',
    fqdn: 'https://app.example.com',
    git_repository: 'https://github.com/user/repo',
    git_branch: 'main',
    created_at: '2024-01-01',
    updated_at: '2024-01-01',
  };

  const mockDatabase = {
    id: 1,
    uuid: 'db-uuid',
    name: 'test-db',
    type: 'postgresql',
    status: 'running',
    is_public: false,
    created_at: '2024-01-01',
    updated_at: '2024-01-01',
  };

  const mockDeployment = {
    id: 1,
    uuid: 'dep-uuid',
    deployment_uuid: 'dep-123',
    application_name: 'test-app',
    status: 'finished',
    force_rebuild: false,
    is_webhook: false,
    is_api: true,
    restart_only: false,
    created_at: '2024-01-01',
    updated_at: '2024-01-01',
  };

  const mockProject = {
    id: 1,
    uuid: 'proj-uuid',
    name: 'test-project',
    description: 'A test project',
    created_at: '2024-01-01',
    updated_at: '2024-01-01',
  };

  const errorResponse = {
    message: 'Resource not found',
  };

  beforeEach(() => {
    mockFetch.mockClear();
    global.fetch = mockFetch;
    client = new CoolifyClient({
      baseUrl: 'http://localhost:3000',
      accessToken: 'test-api-key',
    });
  });

  describe('constructor', () => {
    it('should throw error if baseUrl is missing', () => {
      expect(() => new CoolifyClient({ baseUrl: '', accessToken: 'test' })).toThrow(
        'Coolify base URL is required',
      );
    });

    it('should throw error if accessToken is missing', () => {
      expect(() => new CoolifyClient({ baseUrl: 'http://localhost', accessToken: '' })).toThrow(
        'Coolify access token is required',
      );
    });

    it('should strip trailing slash from baseUrl', () => {
      const c = new CoolifyClient({
        baseUrl: 'http://localhost:3000/',
        accessToken: 'test',
      });
      mockFetch.mockResolvedValueOnce(mockResponse({ version: '1.0.0' }));
      c.getVersion();
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/version',
        expect.any(Object),
      );
    });

    it('should merge customHeaders into outgoing requests', async () => {
      const c = new CoolifyClient({
        baseUrl: 'http://localhost:3000',
        accessToken: 'test-token',
        customHeaders: { 'CF-Access-Client-Id': 'abc', 'CF-Access-Client-Secret': 'xyz' },
      });
      mockFetch.mockResolvedValueOnce(mockResponse([{ uuid: 's1', name: 'srv' }]));

      await c.listServers();

      expect(mockFetch).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({
          headers: expect.objectContaining({
            'CF-Access-Client-Id': 'abc',
            'CF-Access-Client-Secret': 'xyz',
            Authorization: 'Bearer test-token',
          }),
        }),
      );
    });

    it('should filter reserved headers from customHeaders', async () => {
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
      const c = new CoolifyClient({
        baseUrl: 'http://localhost:3000',
        accessToken: 'test-token',
        customHeaders: {
          Authorization: 'Bearer override',
          'Content-Type': 'text/plain',
          'X-Safe-Header': 'allowed',
        },
      });
      mockFetch.mockResolvedValueOnce(mockResponse([{ uuid: 's1', name: 'srv' }]));

      await c.listServers();

      const headers = mockFetch.mock.calls[0][1]?.headers as Record<string, string>;
      expect(headers['Authorization']).toBe('Bearer test-token');
      expect(headers['Content-Type']).toBe('application/json');
      expect(headers['X-Safe-Header']).toBe('allowed');
      expect(warnSpy).toHaveBeenCalledTimes(2);
      warnSpy.mockRestore();
    });
  });

  describe('listServers', () => {
    it('should return a list of servers', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse(mockServers));

      const servers = await client.listServers();
      expect(servers).toEqual(mockServers);
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/servers',
        expect.objectContaining({
          headers: expect.objectContaining({
            'Content-Type': 'application/json',
            Authorization: 'Bearer test-api-key',
          }),
        }),
      );
    });

    it('should handle errors', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse(errorResponse, false, 404));

      await expect(client.listServers()).rejects.toThrow('Resource not found');
    });

    it('should support pagination options', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse(mockServers));

      await client.listServers({ page: 2, per_page: 10 });

      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/servers?page=2&per_page=10',
        expect.any(Object),
      );
    });

    it('should return summary when requested', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse(mockServers));

      const result = await client.listServers({ summary: true });

      expect(result).toEqual([
        {
          uuid: 'test-uuid',
          name: 'test-server',
          ip: '192.168.1.1',
          status: 'running',
          is_reachable: true,
        },
      ]);
    });
  });

  describe('getServer', () => {
    it('should get server info', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse(mockServerInfo));

      const result = await client.getServer('test-uuid');

      expect(result).toEqual(mockServerInfo);
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/servers/test-uuid',
        expect.any(Object),
      );
    });

    it('should handle errors', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse(errorResponse, false, 404));

      await expect(client.getServer('test-uuid')).rejects.toThrow('Resource not found');
    });
  });

  describe('central sanitizer closes nested paths (#334)', () => {
    // The field-test payload shape: an environment embedding full database
    // rows, each embedding destination.server with the settings blob. The
    // per-endpoint fixes never covered this path; the central walker must.
    const leakyEnvironment = {
      id: 5,
      uuid: 'env-uuid',
      name: 'production',
      postgresqls: [
        {
          uuid: 'db-1',
          name: 'main-postgres',
          postgres_password: 'nested-db-secret',
          internal_db_url: 'postgres://postgres:nested-db-secret@db:5432/app',
          destination: {
            id: 0,
            server: {
              uuid: 'srv-0',
              name: 'localhost',
              ip: 'host.docker.internal',
              settings: {
                sentinel_token: 'nested-sentinel-secret',
                logdrain_custom_config: 'Header Authorization Bearer nested-axiom-secret',
                logdrain_axiom_dataset_name: 'coolify-logs',
              },
            },
          },
        },
      ],
      applications: [
        {
          uuid: 'app-1',
          name: 'web',
          manual_webhook_secret_github: 'nested-hmac-secret',
          environment_variables: [{ uuid: 'ev-1', key: 'API_KEY', value: 'nested-env-secret' }],
        },
      ],
    };

    it('masks credentials at every depth of an environment payload', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse(leakyEnvironment));

      const result = (await client.getProjectEnvironment(
        'proj-uuid',
        'production',
      )) as unknown as Record<string, any>;

      const db = result.postgresqls[0];
      expect(db.postgres_password).toBe('***');
      expect(db.internal_db_url).toBe('***');
      expect(db.destination.server).toEqual({
        uuid: 'srv-0',
        name: 'localhost',
        ip: 'host.docker.internal',
      });
      expect(result.applications[0].manual_webhook_secret_github).toBe('***');
      expect(result.applications[0].environment_variables[0].value).toBe('***');
      expect(result.applications[0].environment_variables[0].key).toBe('API_KEY');
      const serialized = JSON.stringify(result);
      expect(serialized).not.toContain('nested-db-secret');
      expect(serialized).not.toContain('nested-sentinel-secret');
      expect(serialized).not.toContain('nested-axiom-secret');
      expect(serialized).not.toContain('nested-hmac-secret');
      expect(serialized).not.toContain('nested-env-secret');
    });

    it('masks a project payload the same way', async () => {
      mockFetch.mockResolvedValueOnce(
        mockResponse({ uuid: 'proj-uuid', name: 'prod', environments: [leakyEnvironment] }),
      );

      const result = (await client.getProject('proj-uuid')) as unknown as Record<string, any>;

      expect(JSON.stringify(result)).not.toContain('nested-db-secret');
      expect(JSON.stringify(result)).not.toContain('nested-sentinel-secret');
    });

    it('masks GitHub App secrets wherever they appear', async () => {
      mockFetch.mockResolvedValueOnce(
        mockResponse([
          { uuid: 'gh-1', name: 'ci-app', client_secret: 'gh-secret', webhook_secret: 'wh-secret' },
        ]),
      );

      const [app] = (await client.listGitHubApps()) as unknown as Array<Record<string, any>>;

      expect(app.client_secret).toBe('***');
      expect(app.webhook_secret).toBe('***');
    });
  });

  describe('get_application credential masking (#332)', () => {
    const leakyApplication = {
      ...mockApplication,
      manual_webhook_secret_github: 'gh-hmac-secret',
      manual_webhook_secret_gitlab: 'gl-hmac-secret',
      http_basic_auth_password: 'basic-secret',
      custom_labels: 'dHJhZWZpay5odHBhc3N3ZA==',
      destination: {
        id: 0,
        network: 'coolify',
        server: {
          id: 0,
          uuid: 'srv-0',
          name: 'localhost',
          ip: 'host.docker.internal',
          status: 'running',
          settings: {
            sentinel_token: 'sentinel-secret',
            logdrain_custom_config: 'Header Authorization Bearer drain-secret',
          },
        },
      },
    };

    it('masks webhook secrets and projects the embedded server by default', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse(leakyApplication));

      const result = (await client.getApplication('app-uuid')) as unknown as Record<string, any>;

      expect(result.manual_webhook_secret_github).toBe('***');
      expect(result.manual_webhook_secret_gitlab).toBe('***');
      expect(result.http_basic_auth_password).toBe('***');
      expect(result.custom_labels).toBe('***');
      expect(result.destination.server).toEqual({
        uuid: 'srv-0',
        name: 'localhost',
        ip: 'host.docker.internal',
        status: 'running',
      });
      const serialized = JSON.stringify(result);
      expect(serialized).not.toContain('hmac-secret');
      expect(serialized).not.toContain('sentinel-secret');
      expect(serialized).not.toContain('drain-secret');
    });

    it('reveal: true returns the app credentials but still projects the server', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse(leakyApplication));

      const result = (await client.getApplication('app-uuid', {
        reveal: true,
      })) as unknown as Record<string, any>;

      expect(result.manual_webhook_secret_github).toBe('gh-hmac-secret');
      expect(result.custom_labels).toBe('dHJhZWZpay5odHBhc3N3ZA==');
      expect(JSON.stringify(result)).not.toContain('sentinel-secret');
    });

    it('updateApplication response is masked', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse(leakyApplication));

      const result = (await client.updateApplication('app-uuid', {
        name: 'test-app',
      })) as unknown as Record<string, any>;

      expect(result.manual_webhook_secret_github).toBe('***');
      expect(JSON.stringify(result)).not.toContain('drain-secret');
    });

    it('listApplications full (non-summary) is masked too', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse([leakyApplication]));

      const [result] = (await client.listApplications()) as unknown as Array<Record<string, any>>;

      expect(result.manual_webhook_secret_github).toBe('***');
      expect(JSON.stringify(result)).not.toContain('sentinel-secret');
    });

    it('passes malformed upstream payloads through untouched instead of crashing', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse(null));
      expect(await client.getApplication('app-uuid')).toBeNull();

      mockFetch.mockResolvedValueOnce(mockResponse(null));
      expect(await client.updateApplication('app-uuid', { name: 'x' })).toBeNull();

      mockFetch.mockResolvedValueOnce(mockResponse(null));
      expect(await client.listApplications()).toBeNull();
    });
  });

  describe('credential masking on detail endpoints (#327/#328)', () => {
    // A pre-4.2 server row as Coolify actually serializes it: sentinel token
    // and log-drain credentials in the clear on the settings blob.
    const leakyServer = {
      id: 9,
      uuid: 'srv-1',
      name: 'prod-1',
      ip: '10.0.0.5',
      user: 'root',
      port: 22,
      status: 'running',
      is_reachable: true,
      created_at: '2024-01-01',
      updated_at: '2024-01-01',
      settings: {
        id: 1,
        server_id: 9,
        is_sentinel_enabled: true,
        sentinel_token: 'sentinel-secret',
        logdrain_axiom_api_key: 'axiom-secret',
        logdrain_axiom_dataset_name: 'coolify-logs',
        logdrain_custom_config: '[OUTPUT] http passwd hunter2',
        logdrain_newrelic_license_key: 'newrelic-secret',
      },
    };

    const projectedServer = {
      uuid: 'srv-1',
      name: 'prod-1',
      ip: '10.0.0.5',
      status: 'running',
      is_reachable: true,
    };

    const leakyDatabase = {
      ...mockDatabase,
      postgres_user: 'postgres',
      postgres_password: 'db-secret',
      internal_db_url: 'postgres://postgres:db-secret@db:5432/app',
      external_db_url: 'postgres://postgres:db-secret@1.2.3.4:5432/app',
      server: leakyServer,
      destination: { id: 3, network: 'coolify', server: leakyServer },
    };

    it('getServer masks sentinel and log-drain credentials but keeps non-secret settings', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse(leakyServer));

      const result = (await client.getServer('srv-1')) as unknown as Record<string, any>;

      expect(result.settings.sentinel_token).toBe('***');
      expect(result.settings.logdrain_axiom_api_key).toBe('***');
      expect(result.settings.logdrain_custom_config).toBe('***');
      expect(result.settings.logdrain_newrelic_license_key).toBe('***');
      expect(result.settings.logdrain_axiom_dataset_name).toBe('coolify-logs');
      expect(result.settings.is_sentinel_enabled).toBe(true);
      expect(result.ip).toBe('10.0.0.5');
      expect(JSON.stringify(result)).not.toContain('sentinel-secret');
    });

    it('listServers full (non-summary) masks the same server secrets', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse([leakyServer]));

      const [result] = (await client.listServers()) as unknown as Array<Record<string, any>>;

      expect(result.settings.sentinel_token).toBe('***');
      expect(JSON.stringify(result)).not.toContain('axiom-secret');
    });

    it('updateServer response masks server secrets', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse(leakyServer));

      const result = (await client.updateServer('srv-1', { name: 'prod-1' })) as unknown as Record<
        string,
        any
      >;

      expect(result.settings.sentinel_token).toBe('***');
    });

    it('getDatabase masks passwords and connection URLs and projects embedded servers', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse(leakyDatabase));

      const result = (await client.getDatabase('db-uuid')) as unknown as Record<string, any>;

      expect(result.postgres_password).toBe('***');
      expect(result.internal_db_url).toBe('***');
      expect(result.external_db_url).toBe('***');
      expect(result.postgres_user).toBe('postgres');
      expect(result.server).toEqual(projectedServer);
      expect(result.destination.server).toEqual(projectedServer);
      expect(result.destination.network).toBe('coolify');
      const serialized = JSON.stringify(result);
      expect(serialized).not.toContain('db-secret');
      expect(serialized).not.toContain('sentinel-secret');
      expect(serialized).not.toContain('hunter2');
    });

    it('getDatabase reveal: true returns the database credentials but still projects servers', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse(leakyDatabase));

      const result = (await client.getDatabase('db-uuid', { reveal: true })) as unknown as Record<
        string,
        any
      >;

      expect(result.postgres_password).toBe('db-secret');
      expect(result.internal_db_url).toContain('db-secret');
      expect(result.server).toEqual(projectedServer);
      expect(JSON.stringify(result)).not.toContain('sentinel-secret');
    });

    it('updateDatabase response is masked', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse(leakyDatabase));

      const result = (await client.updateDatabase('db-uuid', {
        name: 'test-db',
      })) as unknown as Record<string, any>;

      expect(result.postgres_password).toBe('***');
      expect(result.server).toEqual(projectedServer);
    });

    it('getService masks compose bodies and projects embedded servers', async () => {
      mockFetch.mockResolvedValueOnce(
        mockResponse({
          ...mockService,
          docker_compose_raw: 'services:\n  app:\n    environment:\n      PASSWORD: hunter2',
          docker_compose: 'services:\n  app:\n    environment:\n      PASSWORD: hunter2',
          server: leakyServer,
          destination: { id: 3, network: 'coolify', server: leakyServer },
        }),
      );

      const result = (await client.getService('test-uuid')) as unknown as Record<string, any>;

      expect(result.docker_compose_raw).toBe('***');
      expect(result.docker_compose).toBe('***');
      expect(result.server).toEqual(projectedServer);
      expect(result.destination.server).toEqual(projectedServer);
      const serialized = JSON.stringify(result);
      expect(serialized).not.toContain('hunter2');
      expect(serialized).not.toContain('sentinel-secret');
    });

    it('getService reveal: true returns compose bodies but still projects servers', async () => {
      mockFetch.mockResolvedValueOnce(
        mockResponse({
          ...mockService,
          docker_compose_raw: 'services: {}',
          server: leakyServer,
        }),
      );

      const result = (await client.getService('test-uuid', { reveal: true })) as unknown as Record<
        string,
        any
      >;

      expect(result.docker_compose_raw).toBe('services: {}');
      expect(result.server).toEqual(projectedServer);
      expect(JSON.stringify(result)).not.toContain('axiom-secret');
    });

    it('masks private key material on list, get and update; metadata survives (#327)', async () => {
      const pem = '-----BEGIN OPENSSH PRIVATE KEY-----\nabc123\n-----END OPENSSH PRIVATE KEY-----';
      const key = {
        id: 1,
        uuid: 'key-uuid',
        name: 'deploy-key',
        fingerprint: 'SHA256:abcdef',
        public_key: 'ssh-ed25519 AAAA... deploy',
        private_key: pem,
      };

      mockFetch.mockResolvedValueOnce(mockResponse([key]));
      const [listed] = (await client.listPrivateKeys()) as unknown as Array<Record<string, any>>;
      expect(listed.private_key).toBe('***');
      expect(listed.fingerprint).toBe('SHA256:abcdef');
      expect(listed.public_key).toBe('ssh-ed25519 AAAA... deploy');

      mockFetch.mockResolvedValueOnce(mockResponse(key));
      const got = (await client.getPrivateKey('key-uuid')) as unknown as Record<string, any>;
      expect(got.private_key).toBe('***');

      mockFetch.mockResolvedValueOnce(mockResponse(key));
      const updated = (await client.updatePrivateKey('key-uuid', {
        name: 'deploy-key',
      })) as unknown as Record<string, any>;
      expect(updated.private_key).toBe('***');
      expect(JSON.stringify([listed, got, updated])).not.toContain('BEGIN OPENSSH');
    });

    it('masks a PEM echoed back by createPrivateKey', async () => {
      mockFetch.mockResolvedValueOnce(
        mockResponse({ uuid: 'key-uuid', private_key: '-----BEGIN RSA PRIVATE KEY-----' }),
      );

      const created = (await client.createPrivateKey({
        private_key: '-----BEGIN RSA PRIVATE KEY-----',
        name: 'k',
      })) as unknown as Record<string, any>;

      expect(created.uuid).toBe('key-uuid');
      expect(created.private_key).toBe('***');
    });

    it('passes malformed upstream payloads through untouched instead of crashing', async () => {
      // A misbehaving instance (or an HTML error page parsed as null) must not
      // turn a masking pass into a TypeError.
      mockFetch.mockResolvedValueOnce(mockResponse(null));
      expect(await client.updateServer('srv-1', { name: 'x' })).toBeNull();

      mockFetch.mockResolvedValueOnce(mockResponse(null));
      expect(await client.updatePrivateKey('key-uuid', { name: 'x' })).toBeNull();

      mockFetch.mockResolvedValueOnce(mockResponse(null));
      expect(await client.createPrivateKey({ private_key: 'k', name: 'k' })).toBeNull();

      mockFetch.mockResolvedValueOnce(mockResponse(null));
      expect(await client.listPrivateKeys()).toBeNull();

      mockFetch.mockResolvedValueOnce(mockResponse(null));
      expect(await client.listServers()).toBeNull();

      mockFetch.mockResolvedValueOnce(mockResponse(null));
      expect(await client.getDatabase('db-uuid')).toBeNull();
    });

    it('leaves non-object server and destination fields alone when projecting', async () => {
      mockFetch.mockResolvedValueOnce(
        mockResponse({ ...mockDatabase, server: 'srv-by-name', destination: { id: 3 } }),
      );

      const result = (await client.getDatabase('db-uuid')) as unknown as Record<string, any>;

      expect(result.server).toBe('srv-by-name');
      expect(result.destination).toEqual({ id: 3 });

      mockFetch.mockResolvedValueOnce(
        mockResponse({ ...mockDatabase, server: null, destination: { id: 3, server: null } }),
      );
      const withNulls = (await client.getDatabase('db-uuid')) as unknown as Record<string, any>;
      expect(withNulls.server).toBeNull();
      expect(withNulls.destination.server).toBeNull();

      mockFetch.mockResolvedValueOnce(mockResponse({ ...leakyServer, settings: null }));
      const bareServer = (await client.getServer('srv-1')) as unknown as Record<string, any>;
      expect(bareServer.settings).toBeNull();
      expect(bareServer.ip).toBe('10.0.0.5');
    });
  });

  describe('getServerResources', () => {
    it('should get server resources', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse(mockServerResources));

      const result = await client.getServerResources('test-uuid');

      expect(result).toEqual(mockServerResources);
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/servers/test-uuid/resources',
        expect.any(Object),
      );
    });

    it('should handle errors', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse(errorResponse, false, 404));

      await expect(client.getServerResources('test-uuid')).rejects.toThrow('Resource not found');
    });
  });

  describe('listServices', () => {
    it('should list services', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse([mockService]));

      const result = await client.listServices();

      expect(result).toEqual([mockService]);
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/services',
        expect.any(Object),
      );
    });
  });

  describe('getService', () => {
    it('should get service info', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse(mockService));

      const result = await client.getService('test-uuid');

      expect(result).toEqual(mockService);
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/services/test-uuid',
        expect.any(Object),
      );
    });
  });

  describe('createService', () => {
    it('should create a service', async () => {
      const responseData = {
        uuid: 'test-uuid',
        domains: ['test.com'],
      };
      mockFetch.mockResolvedValueOnce(mockResponse(responseData));

      const createData: CreateServiceRequest = {
        name: 'test-service',
        type: 'code-server',
        project_uuid: 'project-uuid',
        environment_uuid: 'env-uuid',
        server_uuid: 'server-uuid',
      };

      const result = await client.createService(createData);

      expect(result).toEqual(responseData);
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/services',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify(createData),
        }),
      );
    });

    it('should pass through already base64-encoded docker_compose_raw', async () => {
      const responseData = {
        uuid: 'compose-uuid',
        domains: ['custom.example.com'],
      };
      mockFetch.mockResolvedValueOnce(mockResponse(responseData));

      const base64Value = 'dmVyc2lvbjogIjMiCnNlcnZpY2VzOgogIGFwcDoKICAgIGltYWdlOiBuZ2lueA==';
      const createData: CreateServiceRequest = {
        name: 'custom-compose-service',
        project_uuid: 'project-uuid',
        environment_uuid: 'env-uuid',
        server_uuid: 'server-uuid',
        docker_compose_raw: base64Value,
      };

      const result = await client.createService(createData);

      expect(result).toEqual(responseData);
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/services',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify(createData),
        }),
      );
    });

    it('should auto base64-encode raw YAML docker_compose_raw', async () => {
      const responseData = { uuid: 'compose-uuid', domains: ['test.com'] };
      mockFetch.mockResolvedValueOnce(mockResponse(responseData));

      const rawYaml = 'services:\n  test:\n    image: nginx';
      const createData: CreateServiceRequest = {
        name: 'raw-compose',
        project_uuid: 'project-uuid',
        environment_uuid: 'env-uuid',
        server_uuid: 'server-uuid',
        docker_compose_raw: rawYaml,
      };

      await client.createService(createData);

      const callBody = JSON.parse(mockFetch.mock.calls[0][1]?.body as string);
      // Should be base64-encoded in the request
      expect(callBody.docker_compose_raw).toBe(Buffer.from(rawYaml, 'utf-8').toString('base64'));
      // Should NOT be the raw YAML
      expect(callBody.docker_compose_raw).not.toBe(rawYaml);
    });
  });

  describe('deleteService', () => {
    it('should delete a service', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ message: 'Service deleted' }));

      const result = await client.deleteService('test-uuid');

      expect(result).toEqual({ message: 'Service deleted' });
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/services/test-uuid',
        expect.objectContaining({
          method: 'DELETE',
        }),
      );
    });

    it('should delete a service with options', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ message: 'Service deleted' }));

      await client.deleteService('test-uuid', {
        deleteVolumes: true,
        dockerCleanup: true,
      });

      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/services/test-uuid?delete_volumes=true&docker_cleanup=true',
        expect.objectContaining({
          method: 'DELETE',
        }),
      );
    });

    it('should delete a service with all options', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ message: 'Service deleted' }));

      await client.deleteService('test-uuid', {
        deleteConfigurations: true,
        deleteVolumes: true,
        dockerCleanup: true,
        deleteConnectedNetworks: true,
      });

      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/services/test-uuid?delete_configurations=true&delete_volumes=true&docker_cleanup=true&delete_connected_networks=true',
        expect.objectContaining({
          method: 'DELETE',
        }),
      );
    });
  });

  describe('applications', () => {
    it('should list applications', async () => {
      const mockApps = [{ id: 1, uuid: 'app-uuid', name: 'test-app' }];
      mockFetch.mockResolvedValueOnce(mockResponse(mockApps));

      const result = await client.listApplications();

      expect(result).toEqual(mockApps);
    });

    it('should start an application', async () => {
      mockFetch.mockResolvedValueOnce(
        mockResponse({ message: 'Started', deployment_uuid: 'dep-uuid' }),
      );

      const result = await client.startApplication('app-uuid', {
        force: true,
      });

      expect(result).toEqual({
        message: 'Started',
        deployment_uuid: 'dep-uuid',
      });
    });

    it('should stop an application', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ message: 'Stopped' }));

      const result = await client.stopApplication('app-uuid');

      expect(result).toEqual({ message: 'Stopped' });
    });
  });

  describe('databases', () => {
    it('should list databases', async () => {
      const mockDbs = [{ id: 1, uuid: 'db-uuid', name: 'test-db' }];
      mockFetch
        .mockResolvedValueOnce(mockResponse(mockDbs))
        .mockResolvedValueOnce(mockResponse([])); // /resources — collision merge (#336)

      const result = await client.listDatabases();

      expect(result).toEqual(mockDbs);
    });

    it('should merge databases /databases dropped on a per-type id collision from /resources', async () => {
      // Coolify keeps a per-type id sequence and GET /databases merges the
      // per-type collections keyed on id — 2 Postgres + 2 Dragonfly with ids
      // 1 and 2 returns only the Dragonflys (#336). /resources sees all four.
      const shadowed = [
        { id: 1, uuid: 'drg-1', name: 'dragonfly-one', status: 'running:healthy' },
        { id: 2, uuid: 'drg-2', name: 'dragonfly-two', status: 'running:healthy' },
      ];
      const resources = [
        {
          uuid: 'pg-1',
          name: 'postgres-one',
          type: 'standalone-postgresql',
          status: 'running:healthy',
        },
        {
          uuid: 'pg-2',
          name: 'postgres-two',
          type: 'standalone-postgresql',
          status: 'running:healthy',
        },
        {
          uuid: 'drg-1',
          name: 'dragonfly-one',
          type: 'standalone-dragonfly',
          status: 'running:healthy',
        },
        // Defensive-filter arms: a row with no uuid and a row whose type is
        // not a string must never be merged in, whatever /resources sends.
        {
          uuid: null,
          name: 'row-without-uuid',
          type: 'standalone-mysql',
          status: 'running:healthy',
        },
        { uuid: 'weird-1', name: 'weird-type-row', type: 42, status: 'running:healthy' },
        {
          uuid: 'drg-2',
          name: 'dragonfly-two',
          type: 'standalone-dragonfly',
          status: 'running:healthy',
        },
        { uuid: 'app-1', name: 'not-a-db', type: 'application', status: 'running:healthy' },
        { uuid: 'svc-1', name: 'also-not-a-db', type: 'service', status: 'running:healthy' },
      ];
      mockFetch
        .mockResolvedValueOnce(mockResponse(shadowed))
        .mockResolvedValueOnce(mockResponse(resources));

      const result = (await client.listDatabases()) as Array<{ uuid: string }>;

      expect(result.map((db) => db.uuid)).toEqual(['drg-1', 'drg-2', 'pg-1', 'pg-2']);
    });

    it('should apply the collision merge to summary projections too', async () => {
      mockFetch
        .mockResolvedValueOnce(
          mockResponse([
            {
              id: 1,
              uuid: 'drg-1',
              name: 'dragonfly-one',
              type: 'standalone-dragonfly',
              status: 'running:healthy',
              is_public: false,
            },
          ]),
        )
        .mockResolvedValueOnce(
          mockResponse([
            {
              uuid: 'drg-1',
              name: 'dragonfly-one',
              type: 'standalone-dragonfly',
              status: 'running:healthy',
            },
            {
              uuid: 'pg-1',
              name: 'postgres-one',
              type: 'standalone-postgresql',
              status: 'running:healthy',
            },
          ]),
        );

      const result = (await client.listDatabases({ summary: true })) as Array<{
        uuid: string;
        type: string;
      }>;

      expect(result.map((db) => db.uuid)).toEqual(['drg-1', 'pg-1']);
      expect(result[1].type).toBe('standalone-postgresql');
    });

    it('should return /databases unchanged when /resources fails', async () => {
      const mockDbs = [{ id: 1, uuid: 'db-uuid', name: 'test-db' }];
      mockFetch
        .mockResolvedValueOnce(mockResponse(mockDbs))
        .mockRejectedValueOnce(new Error('resources unavailable'));

      const result = await client.listDatabases();

      expect(result).toEqual(mockDbs);
    });

    it('should start a database', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ message: 'Started' }));

      const result = await client.startDatabase('db-uuid');

      expect(result).toEqual({ message: 'Started' });
    });
  });

  describe('teams', () => {
    it('should list teams', async () => {
      const mockTeams = [{ id: 1, name: 'test-team', personal_team: false }];
      mockFetch.mockResolvedValueOnce(mockResponse(mockTeams));

      const result = await client.listTeams();

      expect(result).toEqual(mockTeams);
    });

    it('should get current team', async () => {
      const mockTeam = { id: 1, name: 'my-team', personal_team: true };
      mockFetch.mockResolvedValueOnce(mockResponse(mockTeam));

      const result = await client.getCurrentTeam();

      expect(result).toEqual(mockTeam);
    });
  });

  describe('deployments', () => {
    it('should list deployments', async () => {
      const mockDeps = [
        {
          id: 1,
          uuid: 'dep-uuid',
          deployment_uuid: 'dep-123',
          status: 'finished',
        },
      ];
      mockFetch.mockResolvedValueOnce(mockResponse(mockDeps));

      const result = await client.listDeployments();

      expect(result).toEqual(mockDeps);
    });

    it('should deploy by tag', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ message: 'Deployed' }));

      const result = await client.deployByTagOrUuid('my-tag', true);

      expect(result).toEqual({ message: 'Deployed' });
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/deploy?tag=my-tag&force=true',
        expect.any(Object),
      );
    });

    it('should parse the deployments envelope Coolify returns for /deploy (#238)', async () => {
      // Real Coolify returns { deployments: [{ message, resource_uuid, deployment_uuid }] },
      // one entry per triggered deployment (a tag can match several apps).
      mockFetch.mockResolvedValueOnce(
        mockResponse({
          deployments: [
            { message: 'Deployment queued', resource_uuid: 'app-1', deployment_uuid: 'dep-1' },
            { message: 'Deployment queued', resource_uuid: 'app-2', deployment_uuid: 'dep-2' },
          ],
        }),
      );

      const result = await client.deployByTagOrUuid('my-tag', true);

      expect(result).toEqual({
        deployments: [
          { message: 'Deployment queued', resource_uuid: 'app-1', deployment_uuid: 'dep-1' },
          { message: 'Deployment queued', resource_uuid: 'app-2', deployment_uuid: 'dep-2' },
        ],
      });
    });

    it('should deploy by Coolify UUID (24 char alphanumeric)', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ message: 'Deployed' }));

      // Coolify-style UUID: 24 lowercase alphanumeric chars
      await client.deployByTagOrUuid('xs0sgs4gog044s4k4c88kgsc', false);

      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/deploy?uuid=xs0sgs4gog044s4k4c88kgsc&force=false',
        expect.any(Object),
      );
    });

    it('should deploy by standard UUID format', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ message: 'Deployed' }));

      // Standard UUID format with hyphens
      await client.deployByTagOrUuid('a1b2c3d4-e5f6-7890-abcd-ef1234567890', true);

      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/deploy?uuid=a1b2c3d4-e5f6-7890-abcd-ef1234567890&force=true',
        expect.any(Object),
      );
    });

    it('appends pr to redeploy a preview (#425)', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ deployments: [] }));

      await client.deployByTagOrUuid('xs0sgs4gog044s4k4c88kgsc', false, 42);

      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/deploy?uuid=xs0sgs4gog044s4k4c88kgsc&force=false&pr=42',
        expect.any(Object),
      );
    });

    it('refuses pr with a tag before calling Coolify (#425)', async () => {
      await expect(client.deployByTagOrUuid('my-tag', false, 42)).rejects.toThrow(
        'pr needs a single application uuid; "my-tag" reads as a tag or name.',
      );
      expect(mockFetch).not.toHaveBeenCalled();
    });
  });

  describe('private keys', () => {
    it('should list private keys', async () => {
      const mockKeys = [{ id: 1, uuid: 'key-uuid', name: 'my-key' }];
      mockFetch.mockResolvedValueOnce(mockResponse(mockKeys));

      const result = await client.listPrivateKeys();

      expect(result).toEqual(mockKeys);
    });

    it('should create a private key', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ uuid: 'new-key-uuid' }));

      const result = await client.createPrivateKey({
        name: 'new-key',
        private_key: 'ssh-rsa AAAA...',
      });

      expect(result).toEqual({ uuid: 'new-key-uuid' });
    });
  });

  describe('github apps', () => {
    const mockGitHubApp = {
      id: 1,
      uuid: 'gh-app-uuid',
      name: 'my-github-app',
      organization: null,
      api_url: 'https://api.github.com',
      html_url: 'https://github.com',
      custom_user: 'git',
      custom_port: 22,
      app_id: 12345,
      installation_id: 67890,
      client_id: 'client-123',
      is_system_wide: false,
      is_public: false,
      private_key_id: 1,
      team_id: 0,
      type: 'github',
      administration: null,
      contents: null,
      metadata: null,
      pull_requests: null,
      created_at: '2024-01-01',
      updated_at: '2024-01-01',
    };

    it('should list github apps', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse([mockGitHubApp]));

      const result = await client.listGitHubApps();

      expect(result).toEqual([mockGitHubApp]);
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/github-apps',
        expect.any(Object),
      );
    });

    it('should list github apps with summary', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse([mockGitHubApp]));

      const result = await client.listGitHubApps({ summary: true });

      expect(result).toEqual([
        {
          id: 1,
          uuid: 'gh-app-uuid',
          name: 'my-github-app',
          organization: null,
          is_public: false,
          app_id: 12345,
        },
      ]);
    });

    it('should create a github app', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse(mockGitHubApp));

      const result = await client.createGitHubApp({
        name: 'my-github-app',
        api_url: 'https://api.github.com',
        html_url: 'https://github.com',
        app_id: 12345,
        installation_id: 67890,
        client_id: 'client-123',
        client_secret: 'secret-456',
        private_key_uuid: 'key-uuid',
      });

      expect(result).toEqual(mockGitHubApp);
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/github-apps',
        expect.objectContaining({ method: 'POST' }),
      );
    });

    it('should update a github app', async () => {
      const updateResponse = { message: 'GitHub app updated successfully', data: mockGitHubApp };
      mockFetch.mockResolvedValueOnce(mockResponse(updateResponse));

      const result = await client.updateGitHubApp(1, { name: 'updated-app' });

      expect(result).toEqual(updateResponse);
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/github-apps/1',
        expect.objectContaining({
          method: 'PATCH',
          body: JSON.stringify({ name: 'updated-app' }),
        }),
      );
    });

    it('should delete a github app', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ message: 'GitHub app deleted successfully' }));

      const result = await client.deleteGitHubApp(1);

      expect(result).toEqual({ message: 'GitHub app deleted successfully' });
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/github-apps/1',
        expect.objectContaining({ method: 'DELETE' }),
      );
    });
  });

  describe('error handling', () => {
    it('should handle network errors', async () => {
      mockFetch.mockRejectedValueOnce(new TypeError('fetch failed'));

      await expect(client.listServers()).rejects.toThrow('Failed to connect to Coolify server');
    });

    it('ends the errors doctor diagnoses with a pointer to it, and no others (#384)', async () => {
      mockFetch.mockRejectedValueOnce(new TypeError('fetch failed'));
      await expect(client.listServers()).rejects.toThrow(DOCTOR_POINTER);
      expect(errorHint(401, '/servers')).toContain(DOCTOR_POINTER);
      expect(errorHint(403, '/servers')).toContain(DOCTOR_POINTER);
      expect(errorHint(404, '/rollback') ?? '').not.toContain(DOCTOR_POINTER);
      expect(errorHint(405, '/servers') ?? '').not.toContain(DOCTOR_POINTER);
      expect(errorHint(500, '/servers') ?? '').not.toContain(DOCTOR_POINTER);
      // Composition, not just containment: one space, one full stop each.
      expect(errorHint(401, '/servers')).toBe(
        'Check that COOLIFY_ACCESS_TOKEN is valid and has the required scopes for this operation. On Coolify v4.2+, tokens belonging to a Member-role user are read-only and cannot deploy, start, stop, or modify resources. ' +
          DOCTOR_POINTER,
      );
    });

    it('refuses a redirect instead of following it, on both fetch paths (#453)', async () => {
      const redirect = (location: string): Response =>
        ({
          ok: false,
          status: 302,
          statusText: 'Found',
          headers: new Headers({ location }),
          text: async () => '',
        }) as Response;
      mockFetch.mockResolvedValueOnce(
        redirect('https://team.cloudflareaccess.com/cdn-cgi/access/login/x?kid=secret-ish'),
      );
      const error = (await client.listServers().catch((e: unknown) => e)) as CoolifyApiError;
      expect(error).toBeInstanceOf(CoolifyApiError);
      expect(error.status).toBe(302);
      expect(error.message).toContain('Cloudflare Access intercepted the request');
      expect(error.message).toContain('team.cloudflareaccess.com');
      expect(error.message).toContain(DOCTOR_POINTER);
      // The host only: a Location's query can carry anything.
      expect(error.message).not.toContain('kid=');
      expect(mockFetch).toHaveBeenLastCalledWith(
        expect.any(String),
        expect.objectContaining({ redirect: 'manual' }),
      );
      mockFetch.mockResolvedValueOnce(redirect('https://team.cloudflareaccess.com/login'));
      await expect(client.getVersion()).rejects.toThrow('Cloudflare Access intercepted');
      expect(mockFetch).toHaveBeenLastCalledWith(
        expect.any(String),
        expect.objectContaining({ redirect: 'manual' }),
      );
    });

    it('names the fix for each kind of redirect (#453)', () => {
      const base = 'http://coolify.example.com';
      expect(
        redirectError(301, 'https://coolify.example.com/api/v1/servers', base).message,
      ).toContain(
        'Coolify redirects http:// to https:// (HTTP 301). Use https://coolify.example.com as the base URL.',
      );
      expect(redirectError(302, 'https://sso.example.net/login', base).message).toContain(
        'Coolify did not answer: HTTP 302 redirect to sso.example.net.',
      );
      expect(redirectError(302, null, base).message).toContain('redirect to an unstated address');
      expect(redirectError(302, 'http://[bad', base).message).toContain('an unstated address');
      expect(
        redirectError(307, '/api/v1/elsewhere?x=1', 'https://coolify.example.com').message,
      ).toContain('redirect to coolify.example.com/api/v1/elsewhere.');
      // Access on a custom domain is still Access.
      expect(
        redirectError(
          302,
          'https://auth.example.com/cdn-cgi/access/login?k=v',
          'https://coolify.example.com',
        ).message,
      ).toContain('Cloudflare Access intercepted the request');
      // A hostile query naming Access is just another host.
      expect(
        redirectError(
          302,
          'https://evil.example/?next=cloudflareaccess.com',
          'https://coolify.example.com',
        ).message,
      ).toContain('redirect to evil.example.');
    });

    it('does not read a 304, or a 3xx with no headers, as anything but what it is (#453)', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 304,
        statusText: 'Not Modified',
        text: async () => '',
      } as Response);
      await expect(client.listServers()).rejects.toThrow('HTTP 304');
      mockFetch.mockResolvedValueOnce({ ok: false, status: 302, text: async () => '' } as Response);
      await expect(client.listServers()).rejects.toThrow('redirect to an unstated address');
    });

    it('get_version, which bypasses request(), points at doctor on the same two failures (#384)', async () => {
      mockFetch.mockRejectedValueOnce(new TypeError('fetch failed'));
      await expect(client.getVersion()).rejects.toThrow(DOCTOR_POINTER);
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 401,
        statusText: 'Unauthorized',
        text: async () => '',
      } as Response);
      await expect(client.getVersion()).rejects.toThrow(
        `HTTP 401: Unauthorized (Check that COOLIFY_ACCESS_TOKEN is valid`,
      );
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 401,
        statusText: 'Unauthorized',
        text: async () => '',
      } as Response);
      await expect(client.getVersion()).rejects.toThrow(DOCTOR_POINTER);
      // Anything that is not a failed fetch passes through untouched.
      const abort = new DOMException('aborted', 'AbortError');
      mockFetch.mockRejectedValueOnce(abort);
      await expect(client.getVersion()).rejects.toBe(abort);
    });

    it('should handle empty responses', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 204,
        text: async () => '',
      } as Response);

      const result = await client.deleteServer('test-uuid');
      expect(result).toEqual({});
    });

    it('should return plain text responses without JSON parsing', async () => {
      mockFetch.mockResolvedValueOnce(
        mockResponse('log line 1\nlog line 2', true, 200, 'text/plain; charset=utf-8'),
      );

      const result = await client.getApplicationLogs('app-uuid', 50);

      expect(result).toBe('log line 1\nlog line 2');
    });

    it('should fall back to raw text when JSON responses are malformed', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: new Headers({ 'Content-Type': 'application/json' }),
        text: async () => 'not valid json',
      } as Response);

      const result = await client.getApplicationLogs('app-uuid', 50);

      expect(result).toBe('not valid json');
    });

    it('should handle API errors without message', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({}, false, 500));

      await expect(client.listServers()).rejects.toThrow('HTTP 500: Error');
    });

    it('should include validation errors in error message', async () => {
      mockFetch.mockResolvedValueOnce(
        mockResponse(
          {
            message: 'Validation failed.',
            errors: {
              name: ['The name field is required.'],
              email: ['The email must be valid.', 'The email is already taken.'],
            },
          },
          false,
          422,
        ),
      );

      await expect(client.listServers()).rejects.toThrow(
        'Validation failed. - name: The name field is required.; email: The email must be valid., The email is already taken.',
      );
    });

    it('should handle validation errors with string messages', async () => {
      mockFetch.mockResolvedValueOnce(
        mockResponse(
          {
            message: 'Validation failed.',
            errors: {
              docker_compose_raw: 'The docker compose raw field is required.',
            },
          },
          false,
          422,
        ),
      );

      await expect(client.listServers()).rejects.toThrow(
        'Validation failed. - docker_compose_raw: The docker compose raw field is required.',
      );
    });

    it('should handle validation errors with mixed array and string messages', async () => {
      mockFetch.mockResolvedValueOnce(
        mockResponse(
          {
            message: 'Validation failed.',
            errors: {
              name: ['The name field is required.'],
              docker_compose_raw: 'The docker compose raw field is required.',
            },
          },
          false,
          422,
        ),
      );

      await expect(client.listServers()).rejects.toThrow(
        'Validation failed. - name: The name field is required.; docker_compose_raw: The docker compose raw field is required.',
      );
    });

    it('should append a command-length hint on a bodyless 500 from a scheduled-tasks path', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({}, false, 500));

      await expect(
        client.createApplicationScheduledTask('app-uuid', {
          name: 'task',
          command: 'a'.repeat(300),
          frequency: '* * * * *',
        }),
      ).rejects.toThrow(/varchar\(255\)/);
    });
  });

  // =========================================================================
  // Server endpoints - additional coverage
  // =========================================================================
  describe('server operations', () => {
    it('should create a server', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ uuid: 'new-server-uuid' }));

      const result = await client.createServer({
        name: 'new-server',
        ip: '10.0.0.1',
        private_key_uuid: 'key-uuid',
      });

      expect(result).toEqual({ uuid: 'new-server-uuid' });
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/servers',
        expect.objectContaining({
          method: 'POST',
        }),
      );
    });

    it('should update a server', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ ...mockServerInfo, name: 'updated-server' }));

      const result = await client.updateServer('test-uuid', { name: 'updated-server' });

      expect(result.name).toBe('updated-server');
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/servers/test-uuid',
        expect.objectContaining({ method: 'PATCH' }),
      );
    });

    it('should get server domains', async () => {
      const mockDomains = [{ domain: 'example.com', ip: '1.2.3.4' }];
      mockFetch.mockResolvedValueOnce(mockResponse(mockDomains));

      const result = await client.getServerDomains('test-uuid');

      expect(result).toEqual(mockDomains);
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/servers/test-uuid/domains',
        expect.any(Object),
      );
    });

    it('should list destinations for one server (#351)', async () => {
      const mockDestinations = [{ uuid: 'dest-1', name: 'coolify', network: 'coolify' }];
      mockFetch.mockResolvedValueOnce(mockResponse(mockDestinations));

      const result = await client.listDestinations('test-uuid');

      expect(result).toEqual(mockDestinations);
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/servers/test-uuid/destinations',
        expect.any(Object),
      );
    });

    it('should list team-wide destinations when no server is given (#351)', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse([]));

      await client.listDestinations();

      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/destinations',
        expect.any(Object),
      );
    });

    it('maps a 404 on /destinations to a version hint (#351)', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ message: 'Not found.' }, false, 404));

      await expect(client.listDestinations()).rejects.toThrow(/Coolify v4\.2\+/);
    });

    it('names the wrong-server-uuid cause on a /servers/{uuid}/destinations 404 (#351)', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ message: 'Not found.' }, false, 404));

      await expect(client.listDestinations('nope')).rejects.toThrow(/server uuid may be wrong/);
    });

    it('should validate a server', async () => {
      const mockValidation = { valid: true };
      mockFetch.mockResolvedValueOnce(mockResponse(mockValidation));

      const result = await client.validateServer('test-uuid');

      expect(result).toEqual(mockValidation);
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/servers/test-uuid/validate',
        expect.any(Object),
      );
    });
  });

  // =========================================================================
  // Project endpoints
  // =========================================================================
  describe('projects', () => {
    it('should list projects', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse([mockProject]));

      const result = await client.listProjects();

      expect(result).toEqual([mockProject]);
    });

    it('should list projects with pagination', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse([mockProject]));

      await client.listProjects({ page: 1, per_page: 5 });

      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/projects?page=1&per_page=5',
        expect.any(Object),
      );
    });

    it('should list projects with summary', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse([mockProject]));

      const result = await client.listProjects({ summary: true });

      expect(result).toEqual([
        {
          uuid: 'proj-uuid',
          name: 'test-project',
          description: 'A test project',
        },
      ]);
    });

    it('should get a project', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse(mockProject));

      const result = await client.getProject('proj-uuid');

      expect(result).toEqual(mockProject);
    });

    it('should create a project', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ uuid: 'new-proj-uuid' }));

      const result = await client.createProject({ name: 'new-project' });

      expect(result).toEqual({ uuid: 'new-proj-uuid' });
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/projects',
        expect.objectContaining({ method: 'POST' }),
      );
    });

    it('should update a project', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ ...mockProject, name: 'updated-project' }));

      const result = await client.updateProject('proj-uuid', { name: 'updated-project' });

      expect(result.name).toBe('updated-project');
    });

    it('should delete a project', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ message: 'Deleted' }));

      const result = await client.deleteProject('proj-uuid');

      expect(result).toEqual({ message: 'Deleted' });
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/projects/proj-uuid',
        expect.objectContaining({ method: 'DELETE' }),
      );
    });
  });

  // =========================================================================
  // Environment endpoints
  // =========================================================================
  describe('environments', () => {
    const mockEnvironment = {
      id: 1,
      uuid: 'env-uuid',
      name: 'production',
      project_uuid: 'proj-uuid',
      created_at: '2024-01-01',
      updated_at: '2024-01-01',
    };

    it('should list project environments', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse([mockEnvironment]));

      const result = await client.listProjectEnvironments('proj-uuid');

      expect(result).toEqual([mockEnvironment]);
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/projects/proj-uuid/environments',
        expect.any(Object),
      );
    });

    it('should get a project environment', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse(mockEnvironment));

      const result = await client.getProjectEnvironment('proj-uuid', 'production');

      expect(result).toEqual(mockEnvironment);
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/projects/proj-uuid/production',
        expect.any(Object),
      );
    });

    it('should get project environment with missing database types', async () => {
      // Use environment_id to match (what real API uses)
      const mockDbSummaries = [
        {
          uuid: 'pg-uuid',
          name: 'pg-db',
          type: 'postgresql',
          status: 'running',
          is_public: false,
          environment_id: 1,
        },
        {
          uuid: 'dragonfly-uuid',
          name: 'dragonfly-cache',
          type: 'standalone-dragonfly',
          status: 'running',
          is_public: false,
          environment_id: 1,
        },
        {
          uuid: 'other-env-db',
          name: 'other-db',
          type: 'standalone-keydb',
          status: 'running',
          is_public: false,
          environment_id: 999, // different env
        },
      ];

      mockFetch
        .mockResolvedValueOnce(mockResponse(mockEnvironment))
        .mockResolvedValueOnce(mockResponse(mockDbSummaries))
        .mockResolvedValueOnce(mockResponse([])); // /resources — listDatabases collision merge (#336)

      const result = await client.getProjectEnvironmentWithDatabases('proj-uuid', 'production');

      expect(result.uuid).toBe('env-uuid');
      expect(result.dragonflys).toHaveLength(1);
      expect(result.dragonflys![0].uuid).toBe('dragonfly-uuid');
      expect(result.keydbs).toBeUndefined(); // other-env-db is in different env
    });

    it('should match databases by environment_uuid fallback', async () => {
      const mockDbSummaries = [
        {
          uuid: 'keydb-uuid',
          name: 'keydb-cache',
          type: 'standalone-keydb',
          status: 'running',
          is_public: false,
          environment_uuid: 'env-uuid', // matching by uuid
        },
      ];

      mockFetch
        .mockResolvedValueOnce(mockResponse(mockEnvironment))
        .mockResolvedValueOnce(mockResponse(mockDbSummaries))
        .mockResolvedValueOnce(mockResponse([])); // /resources — listDatabases collision merge (#336)

      const result = await client.getProjectEnvironmentWithDatabases('proj-uuid', 'production');

      expect(result.keydbs).toHaveLength(1);
      expect(result.keydbs![0].uuid).toBe('keydb-uuid');
    });

    it('should match databases by environment_name fallback', async () => {
      const mockDbSummaries = [
        {
          uuid: 'clickhouse-uuid',
          name: 'clickhouse-analytics',
          type: 'standalone-clickhouse',
          status: 'running',
          is_public: false,
          environment_name: 'production', // matching by name
        },
      ];

      mockFetch
        .mockResolvedValueOnce(mockResponse(mockEnvironment))
        .mockResolvedValueOnce(mockResponse(mockDbSummaries))
        .mockResolvedValueOnce(mockResponse([])); // /resources — listDatabases collision merge (#336)

      const result = await client.getProjectEnvironmentWithDatabases('proj-uuid', 'production');

      expect(result.clickhouses).toHaveLength(1);
      expect(result.clickhouses![0].uuid).toBe('clickhouse-uuid');
    });

    it('should not add empty arrays when no missing DB types exist', async () => {
      const mockDbSummaries = [
        {
          uuid: 'pg-uuid',
          name: 'pg-db',
          type: 'postgresql', // not a "missing" type
          status: 'running',
          is_public: false,
          environment_id: 1,
        },
      ];

      mockFetch
        .mockResolvedValueOnce(mockResponse(mockEnvironment))
        .mockResolvedValueOnce(mockResponse(mockDbSummaries))
        .mockResolvedValueOnce(mockResponse([])); // /resources — listDatabases collision merge (#336)

      const result = await client.getProjectEnvironmentWithDatabases('proj-uuid', 'production');

      expect(result.dragonflys).toBeUndefined();
      expect(result.keydbs).toBeUndefined();
      expect(result.clickhouses).toBeUndefined();
    });

    it('should create a project environment', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ uuid: 'new-env-uuid' }));

      const result = await client.createProjectEnvironment('proj-uuid', { name: 'staging' });

      expect(result).toEqual({ uuid: 'new-env-uuid' });
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/projects/proj-uuid/environments',
        expect.objectContaining({ method: 'POST' }),
      );
    });

    it('should delete a project environment', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ message: 'Deleted' }));

      const result = await client.deleteProjectEnvironment('project-uuid', 'env-uuid');

      expect(result).toEqual({ message: 'Deleted' });
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/projects/project-uuid/environments/env-uuid',
        expect.objectContaining({ method: 'DELETE' }),
      );
    });
  });

  // =========================================================================
  // Application endpoints - extended coverage
  // =========================================================================
  describe('applications extended', () => {
    it('should list applications with pagination', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse([mockApplication]));

      await client.listApplications({ page: 1, per_page: 20 });

      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/applications?page=1&per_page=20',
        expect.any(Object),
      );
    });

    it('passes a list signal through to fetch, so a caller can abort a hung instance (#393)', async () => {
      const signal = new AbortController().signal;
      for (const call of [
        (): Promise<unknown> => client.listServers({ signal }),
        (): Promise<unknown> => client.listProjects({ signal }),
        (): Promise<unknown> => client.listApplications({ signal }),
        (): Promise<unknown> => client.listServices({ signal }),
        (): Promise<unknown> => client.listDeployments({ signal }),
        (): Promise<unknown> => client.listGitHubApps({ signal }),
      ]) {
        mockFetch.mockResolvedValueOnce(mockResponse([]));
        await call();
        expect(mockFetch).toHaveBeenLastCalledWith(
          expect.any(String),
          expect.objectContaining({ signal }),
        );
      }
      // listDatabases makes two requests; both get it.
      mockFetch.mockResolvedValueOnce(mockResponse([])).mockResolvedValueOnce(mockResponse([]));
      await client.listDatabases({ signal });
      const calls = mockFetch.mock.calls.slice(-2) as Array<[string, RequestInit]>;
      expect(calls.map(([, init]) => init.signal)).toEqual([signal, signal]);
    });

    it('should list applications with summary', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse([mockApplication]));

      const result = await client.listApplications({ summary: true });

      expect(result).toEqual([
        {
          uuid: 'app-uuid',
          name: 'test-app',
          status: 'running',
          fqdn: 'https://app.example.com',
          git_repository: 'https://github.com/user/repo',
          git_branch: 'main',
        },
      ]);
    });

    it('should get an application', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse(mockApplication));

      const result = await client.getApplication('app-uuid');

      expect(result).toEqual(mockApplication);
    });

    describe('verifyApplicationEnvironment', () => {
      const exactApplication = {
        ...mockApplication,
        uuid: 'app-exact-uuid',
        environment_id: 17,
        project_uuid: 'project-exact-uuid',
      };
      const exactEnvironment = {
        id: 17,
        uuid: 'environment-exact-uuid',
        name: 'staging',
        project_uuid: 'project-exact-uuid',
        created_at: '2024-01-01',
        updated_at: '2024-01-01',
        applications: [{ uuid: 'must-not-leak' }],
      };

      it('uses only exact endpoints and returns a minimal identity proof', async () => {
        mockFetch
          .mockResolvedValueOnce(mockResponse(exactApplication))
          .mockResolvedValueOnce(mockResponse(exactEnvironment));

        const result = await client.verifyApplicationEnvironment(
          'app-exact-uuid',
          'project-exact-uuid',
          'staging',
        );

        expect(result).toEqual({
          verified: true,
          application_uuid: 'app-exact-uuid',
          environment: { id: 17, uuid: 'environment-exact-uuid', name: 'staging' },
        });
        expect(JSON.stringify(result)).not.toContain('must-not-leak');
        expect(mockFetch).toHaveBeenCalledTimes(2);
        expect(mockFetch).toHaveBeenNthCalledWith(
          1,
          'http://localhost:3000/api/v1/applications/app-exact-uuid',
          expect.any(Object),
        );
        expect(mockFetch).toHaveBeenNthCalledWith(
          2,
          'http://localhost:3000/api/v1/projects/project-exact-uuid/staging',
          expect.any(Object),
        );
      });

      it('accepts an application response without project_uuid when the environment identity binds it', async () => {
        const withoutProject = { ...exactApplication, project_uuid: undefined };
        mockFetch
          .mockResolvedValueOnce(mockResponse(withoutProject))
          .mockResolvedValueOnce(mockResponse(exactEnvironment));

        await expect(
          client.verifyApplicationEnvironment('app-exact-uuid', 'project-exact-uuid', 'staging'),
        ).resolves.toEqual({
          verified: true,
          application_uuid: 'app-exact-uuid',
          environment: { id: 17, uuid: 'environment-exact-uuid', name: 'staging' },
        });
      });

      it('fails before the environment read when application identity or project drifts', async () => {
        mockFetch.mockResolvedValueOnce(
          mockResponse({ ...exactApplication, uuid: 'different-app-uuid' }),
        );
        await expect(
          client.verifyApplicationEnvironment('app-exact-uuid', 'project-exact-uuid', 'staging'),
        ).rejects.toThrow('Exact application UUID could not be verified');
        expect(mockFetch).toHaveBeenCalledTimes(1);

        mockFetch.mockClear();
        mockFetch.mockResolvedValueOnce(
          mockResponse({ ...exactApplication, project_uuid: 'different-project-uuid' }),
        );
        await expect(
          client.verifyApplicationEnvironment('app-exact-uuid', 'project-exact-uuid', 'staging'),
        ).rejects.toThrow('Exact application project UUID does not match');
        expect(mockFetch).toHaveBeenCalledTimes(1);
      });

      it('rejects missing or drifting environment identity, name, and project', async () => {
        mockFetch.mockResolvedValueOnce(
          mockResponse({ ...exactApplication, environment_id: undefined }),
        );
        await expect(
          client.verifyApplicationEnvironment('app-exact-uuid', 'project-exact-uuid', 'staging'),
        ).rejects.toThrow('Exact application environment identity is unavailable');

        for (const [environment, message] of [
          [
            { ...exactEnvironment, id: 18 },
            'Exact application environment identity does not match',
          ],
          [{ ...exactEnvironment, name: 'production' }, 'Exact environment name does not match'],
          [
            { ...exactEnvironment, project_uuid: 'different-project-uuid' },
            'Exact environment project UUID does not match',
          ],
        ] as const) {
          mockFetch.mockClear();
          mockFetch
            .mockResolvedValueOnce(mockResponse(exactApplication))
            .mockResolvedValueOnce(mockResponse(environment));
          await expect(
            client.verifyApplicationEnvironment('app-exact-uuid', 'project-exact-uuid', 'staging'),
          ).rejects.toThrow(message);
          expect(mockFetch).toHaveBeenCalledTimes(2);
        }
      });
    });

    it('should create application from public repo', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ uuid: 'new-app-uuid' }));

      const result = await client.createApplicationPublic({
        project_uuid: 'proj-uuid',
        server_uuid: 'server-uuid',
        git_repository: 'https://github.com/user/repo',
        git_branch: 'main',
        build_pack: 'nixpacks',
        ports_exposes: '3000',
      });

      expect(result).toEqual({ uuid: 'new-app-uuid' });
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/applications/public',
        expect.objectContaining({ method: 'POST' }),
      );
    });

    it('should create application from private GH repo', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ uuid: 'new-app-uuid' }));

      const result = await client.createApplicationPrivateGH({
        project_uuid: 'proj-uuid',
        server_uuid: 'server-uuid',
        github_app_uuid: 'gh-app-uuid',
        git_repository: 'user/repo',
        git_branch: 'main',
        build_pack: 'nixpacks',
        ports_exposes: '3000',
      });

      expect(result).toEqual({ uuid: 'new-app-uuid' });
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/applications/private-github-app',
        expect.objectContaining({ method: 'POST' }),
      );
    });

    it('should create application from private key repo', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ uuid: 'new-app-uuid' }));

      const result = await client.createApplicationPrivateKey({
        project_uuid: 'proj-uuid',
        server_uuid: 'server-uuid',
        private_key_uuid: 'key-uuid',
        git_repository: 'git@github.com:user/repo.git',
        git_branch: 'main',
        build_pack: 'nixpacks',
        ports_exposes: '22',
      });

      expect(result).toEqual({ uuid: 'new-app-uuid' });
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/applications/private-deploy-key',
        expect.objectContaining({ method: 'POST' }),
      );
    });

    it('should map fqdn to domains in createApplicationPublic', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ uuid: 'new-app-uuid' }));

      await client.createApplicationPublic({
        project_uuid: 'proj-uuid',
        server_uuid: 'server-uuid',
        git_repository: 'https://github.com/user/repo',
        git_branch: 'main',
        build_pack: 'nixpacks',
        ports_exposes: '3000',
        fqdn: 'https://app.example.com',
      });

      const callBody = JSON.parse(mockFetch.mock.calls[0][1]?.body as string);
      expect(callBody.domains).toBe('https://app.example.com');
      expect(callBody.fqdn).toBeUndefined();
    });

    it('should map fqdn to domains in createApplicationPrivateGH', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ uuid: 'new-app-uuid' }));

      await client.createApplicationPrivateGH({
        project_uuid: 'proj-uuid',
        server_uuid: 'server-uuid',
        github_app_uuid: 'gh-app-uuid',
        git_repository: 'user/repo',
        git_branch: 'main',
        build_pack: 'nixpacks',
        ports_exposes: '3000',
        fqdn: 'https://app.example.com',
      });

      const callBody = JSON.parse(mockFetch.mock.calls[0][1]?.body as string);
      expect(callBody.domains).toBe('https://app.example.com');
      expect(callBody.fqdn).toBeUndefined();
    });

    it('should map fqdn to domains in createApplicationPrivateKey', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ uuid: 'new-app-uuid' }));

      await client.createApplicationPrivateKey({
        project_uuid: 'proj-uuid',
        server_uuid: 'server-uuid',
        private_key_uuid: 'key-uuid',
        git_repository: 'git@github.com:user/repo.git',
        git_branch: 'main',
        build_pack: 'nixpacks',
        ports_exposes: '22',
        fqdn: 'https://app.example.com',
      });

      const callBody = JSON.parse(mockFetch.mock.calls[0][1]?.body as string);
      expect(callBody.domains).toBe('https://app.example.com');
      expect(callBody.fqdn).toBeUndefined();
    });

    it('should map fqdn to domains in createApplicationDockerImage', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ uuid: 'new-app-uuid' }));

      await client.createApplicationDockerImage({
        project_uuid: 'proj-uuid',
        server_uuid: 'server-uuid',
        docker_registry_image_name: 'traefik/whoami',
        ports_exposes: '80',
        fqdn: 'https://whoami.example.com',
      });

      const callBody = JSON.parse(mockFetch.mock.calls[0][1]?.body as string);
      expect(callBody.domains).toBe('https://whoami.example.com');
      expect(callBody.fqdn).toBeUndefined();
    });

    it('should map fqdn to domains in createApplicationDockerfile', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ uuid: 'new-app-uuid' }));

      await client.createApplicationDockerfile({
        project_uuid: 'proj-uuid',
        server_uuid: 'server-uuid',
        dockerfile: 'FROM nginx',
        fqdn: 'https://app.example.com',
      });

      const callBody = JSON.parse(mockFetch.mock.calls[0][1]?.body as string);
      expect(callBody.domains).toBe('https://app.example.com');
      expect(callBody.fqdn).toBeUndefined();
    });

    it('should map fqdn to domains in createApplicationDockerCompose', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ uuid: 'new-app-uuid' }));

      await client.createApplicationDockerCompose({
        project_uuid: 'proj-uuid',
        server_uuid: 'server-uuid',
        docker_compose_raw: 'version: "3"\n',
        fqdn: 'https://compose.example.com',
      });

      const callBody = JSON.parse(mockFetch.mock.calls[0][1]?.body as string);
      expect(callBody.domains).toBe('https://compose.example.com');
      expect(callBody.fqdn).toBeUndefined();
    });

    it('should accept explicit domains and prefer it over fqdn', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ uuid: 'new-app-uuid' }));

      await client.createApplicationDockerImage({
        project_uuid: 'proj-uuid',
        server_uuid: 'server-uuid',
        docker_registry_image_name: 'traefik/whoami',
        ports_exposes: '80',
        fqdn: 'https://from-fqdn.example.com',
        domains: 'https://from-domains.example.com',
      });

      const callBody = JSON.parse(mockFetch.mock.calls[0][1]?.body as string);
      expect(callBody.domains).toBe('https://from-domains.example.com');
      expect(callBody.fqdn).toBeUndefined();
    });

    it('should pass instant_deploy and custom_* fields through createApplicationDockerImage', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ uuid: 'new-app-uuid' }));

      await client.createApplicationDockerImage({
        project_uuid: 'proj-uuid',
        server_uuid: 'server-uuid',
        docker_registry_image_name: 'traefik/whoami',
        ports_exposes: '80',
        instant_deploy: true,
        custom_docker_run_options: '--network=my-net',
        custom_labels: 'dHJhZWZpaw==',
      });

      const callBody = JSON.parse(mockFetch.mock.calls[0][1]?.body as string);
      expect(callBody.instant_deploy).toBe(true);
      expect(callBody.custom_docker_run_options).toBe('--network=my-net');
      expect(callBody.custom_labels).toBe('dHJhZWZpaw==');
    });

    // Regression for #178 — verify build-config and health_check_* fields reach
    // the wire, not just zod-accepted then silently stripped by the hand-pick.
    it('should pass build-config and health_check fields through createApplicationPublic', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ uuid: 'new-app-uuid' }));

      await client.createApplicationPublic({
        project_uuid: 'proj-uuid',
        server_uuid: 'server-uuid',
        git_repository: 'https://github.com/user/monorepo',
        git_branch: 'main',
        build_pack: 'dockerfile',
        ports_exposes: '3000',
        base_directory: '/apps/api',
        publish_directory: '/dist',
        install_command: 'pnpm install',
        build_command: 'pnpm build',
        start_command: 'node dist/main.js',
        dockerfile_location: '/apps/api/Dockerfile',
        watch_paths: 'apps/api/**',
        health_check_enabled: true,
        health_check_path: '/health',
        health_check_port: 3000,
        health_check_start_period: 60,
      });

      const callBody = JSON.parse(mockFetch.mock.calls[0][1]?.body as string);
      expect(callBody.base_directory).toBe('/apps/api');
      expect(callBody.publish_directory).toBe('/dist');
      expect(callBody.install_command).toBe('pnpm install');
      expect(callBody.build_command).toBe('pnpm build');
      expect(callBody.start_command).toBe('node dist/main.js');
      expect(callBody.dockerfile_location).toBe('/apps/api/Dockerfile');
      expect(callBody.watch_paths).toBe('apps/api/**');
      expect(callBody.health_check_enabled).toBe(true);
      expect(callBody.health_check_path).toBe('/health');
      expect(callBody.health_check_port).toBe(3000);
      expect(callBody.health_check_start_period).toBe(60);
    });

    it('should pass build-config and health_check fields through createApplicationPrivateGH', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ uuid: 'new-app-uuid' }));

      await client.createApplicationPrivateGH({
        project_uuid: 'proj-uuid',
        server_uuid: 'server-uuid',
        github_app_uuid: 'gh-app-uuid',
        git_repository: 'org/monorepo',
        git_branch: 'main',
        base_directory: '/apps/api',
        dockerfile_location: '/apps/api/Dockerfile',
        watch_paths: 'apps/api/**',
        health_check_enabled: true,
        health_check_path: '/health',
      });

      const callBody = JSON.parse(mockFetch.mock.calls[0][1]?.body as string);
      expect(callBody.base_directory).toBe('/apps/api');
      expect(callBody.dockerfile_location).toBe('/apps/api/Dockerfile');
      expect(callBody.watch_paths).toBe('apps/api/**');
      expect(callBody.health_check_enabled).toBe(true);
      expect(callBody.health_check_path).toBe('/health');
    });

    it('should pass build-config and health_check fields through createApplicationPrivateKey', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ uuid: 'new-app-uuid' }));

      await client.createApplicationPrivateKey({
        project_uuid: 'proj-uuid',
        server_uuid: 'server-uuid',
        private_key_uuid: 'key-uuid',
        git_repository: 'git@github.com:org/monorepo.git',
        git_branch: 'main',
        base_directory: '/apps/api',
        publish_directory: '/dist',
        install_command: 'pnpm install',
        build_command: 'pnpm build',
        start_command: 'node dist/main.js',
        dockerfile_location: '/apps/api/Dockerfile',
        watch_paths: 'apps/api/**',
        health_check_enabled: true,
        health_check_path: '/health',
        health_check_port: 3000,
      });

      const callBody = JSON.parse(mockFetch.mock.calls[0][1]?.body as string);
      expect(callBody.base_directory).toBe('/apps/api');
      expect(callBody.dockerfile_location).toBe('/apps/api/Dockerfile');
      expect(callBody.watch_paths).toBe('apps/api/**');
      expect(callBody.health_check_path).toBe('/health');
      expect(callBody.health_check_port).toBe(3000);
    });

    it('should pass health_check fields through createApplicationDockerImage (build-config N/A)', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ uuid: 'new-app-uuid' }));

      await client.createApplicationDockerImage({
        project_uuid: 'proj-uuid',
        server_uuid: 'server-uuid',
        docker_registry_image_name: 'traefik/whoami',
        ports_exposes: '80',
        health_check_enabled: true,
        health_check_path: '/health',
        health_check_port: 80,
        health_check_method: 'GET',
        health_check_scheme: 'http',
        health_check_return_code: 200,
        health_check_interval: 30,
        health_check_timeout: 5,
        health_check_retries: 3,
        health_check_start_period: 60,
      });

      const callBody = JSON.parse(mockFetch.mock.calls[0][1]?.body as string);
      expect(callBody.health_check_enabled).toBe(true);
      expect(callBody.health_check_path).toBe('/health');
      expect(callBody.health_check_port).toBe(80);
      expect(callBody.health_check_method).toBe('GET');
      expect(callBody.health_check_scheme).toBe('http');
      expect(callBody.health_check_return_code).toBe(200);
      expect(callBody.health_check_interval).toBe(30);
      expect(callBody.health_check_timeout).toBe(5);
      expect(callBody.health_check_retries).toBe(3);
      expect(callBody.health_check_start_period).toBe(60);
    });

    it('should pass dockerfile_target_build through updateApplication (PATCH-only field)', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse(mockApplication));

      await client.updateApplication('app-uuid', {
        dockerfile_location: '/apps/api/Dockerfile',
        dockerfile_target_build: 'production',
        base_directory: '/apps/api',
      });

      const callBody = JSON.parse(mockFetch.mock.calls[0][1]?.body as string);
      expect(callBody.dockerfile_location).toBe('/apps/api/Dockerfile');
      expect(callBody.dockerfile_target_build).toBe('production');
      expect(callBody.base_directory).toBe('/apps/api');
    });

    it('should pass custom_network_aliases through updateApplication (#254)', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse(mockApplication));

      await client.updateApplication('app-uuid', {
        custom_network_aliases: 'media-asr',
      });

      const callBody = JSON.parse(mockFetch.mock.calls[0][1]?.body as string);
      expect(callBody.custom_network_aliases).toBe('media-asr');
    });

    it('should pass destination_uuid through in createApplicationPublic', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ uuid: 'new-app-uuid' }));

      await client.createApplicationPublic({
        project_uuid: 'proj-uuid',
        server_uuid: 'server-uuid',
        destination_uuid: 'dest-uuid',
        git_repository: 'https://github.com/user/repo',
        git_branch: 'main',
        build_pack: 'nixpacks',
        ports_exposes: '3000',
      });

      const callBody = JSON.parse(mockFetch.mock.calls[0][1]?.body as string);
      expect(callBody.destination_uuid).toBe('dest-uuid');
    });

    it('should map fqdn to domains in updateApplication', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse(mockApplication));

      await client.updateApplication('app-uuid', { fqdn: 'https://new.example.com' });

      const callBody = JSON.parse(mockFetch.mock.calls[0][1]?.body as string);
      expect(callBody.domains).toBe('https://new.example.com');
      expect(callBody.fqdn).toBeUndefined();
    });

    it('should handle fqdn and docker_compose_raw together in updateApplication', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse(mockApplication));

      const compose = 'version: "3"\nservices:\n  app:\n    image: nginx';

      await client.updateApplication('app-uuid', {
        fqdn: 'https://combo.example.com',
        docker_compose_raw: compose,
      });

      const callBody = JSON.parse(mockFetch.mock.calls[0][1]?.body as string);
      expect(callBody.domains).toBe('https://combo.example.com');
      expect(callBody.fqdn).toBeUndefined();
      expect(callBody.docker_compose_raw).toBe(Buffer.from(compose).toString('base64'));
    });

    it('should not modify request body when fqdn is not provided', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ uuid: 'new-app-uuid' }));

      await client.createApplicationPublic({
        project_uuid: 'proj-uuid',
        server_uuid: 'server-uuid',
        git_repository: 'https://github.com/user/repo',
        git_branch: 'main',
        build_pack: 'nixpacks',
        ports_exposes: '3000',
      });

      const callBody = JSON.parse(mockFetch.mock.calls[0][1]?.body as string);
      expect(callBody.fqdn).toBeUndefined();
      expect(callBody.domains).toBeUndefined();
    });

    it('should create application from dockerfile', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ uuid: 'new-app-uuid' }));

      const result = await client.createApplicationDockerfile({
        project_uuid: 'proj-uuid',
        server_uuid: 'server-uuid',
        dockerfile: 'FROM node:18',
      });

      expect(result).toEqual({ uuid: 'new-app-uuid' });
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/applications/dockerfile',
        expect.objectContaining({ method: 'POST' }),
      );
    });

    it('should create application from docker image', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ uuid: 'new-app-uuid' }));

      const result = await client.createApplicationDockerImage({
        project_uuid: 'proj-uuid',
        server_uuid: 'server-uuid',
        docker_registry_image_name: 'nginx:latest',
        ports_exposes: '80',
      });

      expect(result).toEqual({ uuid: 'new-app-uuid' });
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/applications/dockerimage',
        expect.objectContaining({ method: 'POST' }),
      );
    });

    it('should create application from docker compose', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ uuid: 'new-app-uuid' }));

      const result = await client.createApplicationDockerCompose({
        project_uuid: 'proj-uuid',
        server_uuid: 'server-uuid',
        docker_compose_raw: 'version: "3"',
      });

      expect(result).toEqual({ uuid: 'new-app-uuid' });
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/applications/dockercompose',
        expect.objectContaining({ method: 'POST' }),
      );
    });

    it('should auto base64-encode docker_compose_raw in createApplicationDockerCompose', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ uuid: 'new-app-uuid' }));

      const rawYaml = 'services:\n  app:\n    image: nginx';
      await client.createApplicationDockerCompose({
        project_uuid: 'proj-uuid',
        server_uuid: 'server-uuid',
        docker_compose_raw: rawYaml,
      });

      const callBody = JSON.parse(mockFetch.mock.calls[0][1]?.body as string);
      expect(callBody.docker_compose_raw).toBe(Buffer.from(rawYaml, 'utf-8').toString('base64'));
    });

    /**
     * Issue #76 - Client Layer Behavior Test
     *
     * This test documents that the client passes through whatever data it receives.
     * The client itself is NOT buggy - it correctly sends all fields to the API.
     *
     * The FIX for #76 is in mcp-server.ts which now strips 'action' before
     * calling client methods. This test ensures the client behavior remains
     * predictable (pass-through) so the MCP server layer must handle filtering.
     */
    it('client passes through action field when included in create data (documents #76 fix location)', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ uuid: 'new-app-uuid' }));

      // This simulates what mcp-server.ts does: passing full args with action
      const argsFromMcpTool = {
        action: 'create_public', // This should NOT be sent to the API
        project_uuid: 'proj-uuid',
        server_uuid: 'server-uuid',
        git_repository: 'https://github.com/user/repo',
        git_branch: 'main',
        build_pack: 'nixpacks',
        ports_exposes: '3000',
      };

      await client.createApplicationPublic(argsFromMcpTool as any);

      // This assertion proves the bug: 'action' IS included in the request body
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/applications/public',
        expect.objectContaining({
          method: 'POST',
          body: expect.stringContaining('"action":"create_public"'),
        }),
      );
    });

    it('should update an application', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ ...mockApplication, name: 'updated-app' }));

      const result = await client.updateApplication('app-uuid', { name: 'updated-app' });

      expect(result.name).toBe('updated-app');
    });

    it('should update an application and verify request body', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ ...mockApplication, name: 'updated-app' }));

      await client.updateApplication('app-uuid', { name: 'updated-app', description: 'new desc' });

      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/applications/app-uuid',
        expect.objectContaining({
          method: 'PATCH',
          body: JSON.stringify({ name: 'updated-app', description: 'new desc' }),
        }),
      );
    });

    it('should auto base64-encode docker_compose_raw in updateApplication', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse(mockApplication));

      const rawYaml = 'services:\n  app:\n    image: nginx';
      await client.updateApplication('app-uuid', { docker_compose_raw: rawYaml });

      const callBody = JSON.parse(mockFetch.mock.calls[0][1]?.body as string);
      expect(callBody.docker_compose_raw).toBe(Buffer.from(rawYaml, 'utf-8').toString('base64'));
    });

    /**
     * Issue #76 - Client Layer Behavior Test
     *
     * This test documents that the client passes through whatever data it receives.
     * The client itself is NOT buggy - it correctly sends all fields to the API.
     *
     * The FIX for #76 is in mcp-server.ts which now strips 'action' before
     * calling client methods. This test ensures the client behavior remains
     * predictable (pass-through) so the MCP server layer must handle filtering.
     */
    it('client passes through action field when included in update data (documents #76 fix location)', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ ...mockApplication, name: 'updated-app' }));

      // This simulates what mcp-server.ts does: passing the full args object including 'action'
      const argsFromMcpTool = {
        action: 'update', // This should NOT be sent to the API
        uuid: 'app-uuid', // This is extracted separately
        name: 'updated-app',
        description: 'new desc',
      };

      // The client passes whatever it receives to the API
      await client.updateApplication('app-uuid', argsFromMcpTool as any);

      // This assertion proves the bug: 'action' IS included in the request body
      // The Coolify API will reject this with "action: This field is not allowed"
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/applications/app-uuid',
        expect.objectContaining({
          method: 'PATCH',
          body: expect.stringContaining('"action":"update"'),
        }),
      );
    });

    it('should delete an application', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ message: 'Deleted' }));

      const result = await client.deleteApplication('app-uuid');

      expect(result).toEqual({ message: 'Deleted' });
    });

    it('should delete an application with options', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ message: 'Deleted' }));

      await client.deleteApplication('app-uuid', {
        deleteVolumes: true,
        dockerCleanup: true,
        deleteConfigurations: true,
        deleteConnectedNetworks: true,
      });

      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/applications/app-uuid?delete_configurations=true&delete_volumes=true&docker_cleanup=true&delete_connected_networks=true',
        expect.objectContaining({ method: 'DELETE' }),
      );
    });

    // Verified against a live Coolify instance: log endpoints return
    // { logs: "..." }, not a bare string. getApplicationLogs declared
    // Promise<string> while returning that object unchanged — the tests below
    // mocked a bare string, which is why the type lie went unnoticed (#300).
    it('unwraps the { logs } envelope Coolify actually returns', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ logs: 'line 1\nline 2' }));

      const result = await client.getApplicationLogs('app-uuid', 50);

      expect(result).toBe('line 1\nline 2');
      expect(typeof result).toBe('string');
    });

    it('still accepts a bare string body from older instances', async () => {
      mockFetch.mockResolvedValueOnce(
        mockResponse('raw log text', true, 200, 'text/plain; charset=utf-8'),
      );

      await expect(client.getApplicationLogs('app-uuid')).resolves.toBe('raw log text');
    });

    it('stringifies a non-string logs value rather than leaking a number', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ logs: 12345 }));

      // The declared return type is string; anything else would make it a lie
      // again, which is the bug this whole normaliser exists to fix.
      await expect(client.getApplicationLogs('app-uuid')).resolves.toBe('12345');
    });

    it('treats a null logs value as empty rather than the string "null"', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ logs: null }));

      await expect(client.getApplicationLogs('app-uuid')).resolves.toBe('');
    });

    it('defaults database logs to 100 lines when not specified', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ logs: '' }));

      await client.getDatabaseLogs('db-uuid');

      expect(mockFetch.mock.calls[0][0]).toContain('lines=100');
    });

    it('returns an empty string rather than undefined for an unrecognised body', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ unexpected: true }));

      await expect(client.getApplicationLogs('app-uuid')).resolves.toBe('');
    });

    it('sends show_timestamps only when asked', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ logs: '' }));
      await client.getApplicationLogs('app-uuid', 10, true);
      expect(mockFetch.mock.calls[0][0]).toContain('show_timestamps=true');

      mockFetch.mockResolvedValueOnce(mockResponse({ logs: '' }));
      await client.getApplicationLogs('app-uuid', 10);
      expect(mockFetch.mock.calls[1][0]).not.toContain('show_timestamps');
    });

    it('gets database logs (#300)', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ logs: 'db line' }));

      const result = await client.getDatabaseLogs('db-uuid', 50);

      expect(result).toBe('db line');
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/databases/db-uuid/logs?lines=50',
        expect.any(Object),
      );
    });

    it('gets service logs for a named container, which Coolify requires (#300)', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ logs: 'svc line' }));

      const result = await client.getServiceLogs('svc-uuid', 'postgres', 25);

      expect(result).toBe('svc line');
      const url = mockFetch.mock.calls[0][0] as string;
      expect(url).toContain('/services/svc-uuid/logs?');
      expect(url).toContain('sub_service_name=postgres');
      expect(url).toContain('lines=25');
    });

    it('url-encodes a container name with awkward characters', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ logs: '' }));

      await client.getServiceLogs('svc-uuid', 'my service/db');

      expect(mockFetch.mock.calls[0][0]).toContain('sub_service_name=my+service%2Fdb');
    });

    it('lists the containers inside a service (#300)', async () => {
      mockFetch
        .mockResolvedValueOnce(mockResponse([{ uuid: 'a1', name: 'app-one' }]))
        .mockResolvedValueOnce(mockResponse([{ uuid: 'd1', name: 'postgres' }]));

      await expect(client.listServiceApplications('svc-uuid')).resolves.toEqual([
        { uuid: 'a1', name: 'app-one' },
      ]);
      await expect(client.listServiceDatabases('svc-uuid')).resolves.toEqual([
        { uuid: 'd1', name: 'postgres' },
      ]);
      expect(mockFetch).toHaveBeenNthCalledWith(
        1,
        'http://localhost:3000/api/v1/services/svc-uuid/applications',
        expect.any(Object),
      );
      expect(mockFetch).toHaveBeenNthCalledWith(
        2,
        'http://localhost:3000/api/v1/services/svc-uuid/databases',
        expect.any(Object),
      );
    });

    it('should get application logs', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse('log line 1\nlog line 2'));

      const result = await client.getApplicationLogs('app-uuid', 50);

      expect(result).toBe('log line 1\nlog line 2');
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/applications/app-uuid/logs?lines=50',
        expect.any(Object),
      );
    });

    it('should restart an application', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ message: 'Restarted' }));

      const result = await client.restartApplication('app-uuid');

      expect(result).toEqual({ message: 'Restarted' });
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/applications/app-uuid/restart',
        expect.objectContaining({ method: 'POST' }),
      );
    });
  });

  // =========================================================================
  // Application Environment Variables
  // =========================================================================
  describe('application environment variables', () => {
    const mockEnvVar = {
      uuid: 'env-var-uuid',
      key: 'API_KEY',
      value: 'secret123',
      is_buildtime: false,
      is_runtime: true,
    };

    describe('environment mutation response masking', () => {
      const request = { key: 'COMPOSER_AUTH', value: '{{team.COMPOSER_AUTH}}' };
      const resolved = JSON.stringify({ 'github-oauth': { 'github.com': 'synthetic-credential' } });
      const row = {
        uuid: 'env-var-uuid',
        ...request,
        real_value: resolved,
        is_buildtime: true,
        is_runtime: false,
        is_preview: false,
      };
      const masked = { ...row, value: '***', real_value: '***' };

      const envError = async (
        body: unknown,
        status: number,
        contentType = 'application/json',
      ): Promise<string> => {
        mockFetch.mockResolvedValueOnce(mockResponse(body, false, status, contentType));
        const error = await client
          .updateApplicationEnvVar('app-uuid', request)
          .catch((e: unknown) => e);
        expect(error).toBeInstanceOf(CoolifyApiError);
        expect((error as CoolifyApiError).status).toBe(status);
        expect((error as CoolifyApiError).body).toBeUndefined();
        return (error as CoolifyApiError).message;
      };

      it('keeps validation field names and messages but masks the submitted value', async () => {
        const message = await envError(
          {
            message: 'The given data was invalid.',
            errors: {
              is_build_time: ['This field is not allowed.'],
              value: [`The value ${request.value} is invalid.`],
            },
          },
          422,
        );
        expect(message).toBe(
          'The given data was invalid. - is_build_time: This field is not allowed.; value: The value *** is invalid.',
        );
      });

      it('masks submitted values in bulk requests', async () => {
        mockFetch.mockResolvedValueOnce(
          mockResponse({ message: `Bad ${request.value} and ${resolved}x` }, false, 400),
        );
        const error = await client
          .bulkUpdateApplicationEnvVars('app-uuid', {
            data: [request, { key: 'OTHER', value: `${resolved}x` }],
          })
          .catch((e: unknown) => e);
        expect((error as Error).message).toBe('Bad *** and ***');
      });

      it.each([
        ['a', 'The given data was invalid.'],
        ['data', 'The given *** was invalid.'],
      ])('masks a submitted value of 4+ characters only (%s)', async (value, expected) => {
        mockFetch.mockResolvedValueOnce(
          mockResponse({ message: 'The given data was invalid.' }, false, 422),
        );
        const error = await client
          .updateApplicationEnvVar('app-uuid', { key: 'K', value })
          .catch((e: unknown) => e);
        expect((error as Error).message).toBe(expected);
      });

      it('keeps the Member-role hint on a 403', async () => {
        const message = await envError({ message: 'Forbidden.' }, 403);
        expect(message).toContain('Member-role user are read-only');
      });

      it.each([
        [
          { message: `SQLSTATE: insert values (${request.value}, ${resolved})` },
          'application/json',
        ],
        [resolved, 'text/plain'],
        [`<html>${resolved}</html>`, 'text/html'],
      ])('reports only the status for a 5xx (%#)', async (body, contentType) => {
        const message = await envError(body, 500, contentType);
        expect(message).toBe('HTTP 500: Error');
      });

      it('reports a redirect as a redirect, without its query', async () => {
        const response = mockResponse('', false, 302, 'text/plain');
        response.headers.set('location', `https://example.com/login?next=${resolved}`);
        mockFetch.mockResolvedValueOnce(response);
        const error = await client
          .updateApplicationEnvVar('app-uuid', request)
          .catch((e: unknown) => e);
        expect((error as CoolifyApiError).status).toBe(302);
        expect((error as Error).message).not.toContain('synthetic-credential');
      });

      it.each([
        [resolved, 'text/plain'],
        [`<html>${resolved}</html>`, 'text/html'],
        [`{"real_value":"${resolved}`, 'application/json'],
        ['"synthetic-credential"', 'application/json'],
      ])(
        'acknowledges opaque environment success bodies without echoing them',
        async (body, contentType) => {
          const response = mockResponse(body, true, 200, contentType);
          response.text = async () => body;
          mockFetch.mockResolvedValueOnce(response);
          expect(await client.updateApplicationEnvVar('app-uuid', request)).toEqual({
            message: 'Environment mutation completed.',
          });
        },
      );

      it('reports a connection failure without the raw cause', async () => {
        mockFetch.mockRejectedValueOnce(new TypeError(`fetch failed: ${resolved}`));
        const error = await client
          .updateApplicationEnvVar('app-uuid', request)
          .catch((e: unknown) => e);
        expect((error as Error).message).toMatch(/^Failed to connect to Coolify server at /);
        expect((error as Error).message).not.toContain('synthetic-credential');
        expect((error as Error).cause).toBeUndefined();
      });

      it.each(['application', 'service', 'database'] as const)(
        'preserves explicit %s environment reads',
        async (resource) => {
          mockFetch.mockResolvedValueOnce(mockResponse([row]));
          const readers = {
            application: () => client.listApplicationEnvVars('app-uuid', { reveal: true }),
            service: () => client.listServiceEnvVars('svc-uuid', { reveal: true }),
            database: () => client.listDatabaseEnvVars('db-uuid', { reveal: true }),
          };
          expect(await readers[resource]()).toEqual([row]);
        },
      );

      it.each(['application', 'service', 'database'] as const)(
        'masks every %s environment mutation, including nested values',
        async (resource) => {
          const methods = {
            application: [
              () => client.createApplicationEnvVar('app-uuid', request),
              () => client.updateApplicationEnvVar('app-uuid', request),
              () => client.bulkUpdateApplicationEnvVars('app-uuid', { data: [request] }),
              () => client.deleteApplicationEnvVar('app-uuid', 'env-var-uuid'),
            ],
            service: [
              () => client.createServiceEnvVar('svc-uuid', request),
              () => client.updateServiceEnvVar('svc-uuid', request),
              () => client.bulkUpdateServiceEnvVars('svc-uuid', { data: [request] }),
              () => client.deleteServiceEnvVar('svc-uuid', 'env-var-uuid'),
            ],
            database: [
              () => client.createDatabaseEnvVar('db-uuid', request),
              () => client.updateDatabaseEnvVar('db-uuid', request),
              () => client.bulkUpdateDatabaseEnvVars('db-uuid', { data: [request] }),
              () => client.deleteDatabaseEnvVar('db-uuid', 'env-var-uuid'),
            ],
          };
          for (const mutate of methods[resource]) {
            for (const [response, expected] of [
              [row, masked],
              [[row], [masked]],
              [
                { data: [{ ...row, nested: { value: resolved, real_value: resolved } }] },
                { data: [{ ...masked, nested: { value: '***', real_value: '***' } }] },
              ],
            ]) {
              mockFetch.mockResolvedValueOnce(mockResponse(response));
              expect(await mutate()).toEqual(expected);
              const sent = mockFetch.mock.calls.at(-1)?.[1]?.body;
              if (sent)
                expect(JSON.parse(String(sent))).toEqual(
                  String(sent).includes('"data"') ? { data: [request] } : request,
                );
            }
          }
        },
      );
    });

    it('should list application env vars with values masked by default (#159)', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse([mockEnvVar]));

      const result = await client.listApplicationEnvVars('app-uuid');

      // value masked, metadata preserved
      expect(result).toEqual([
        {
          uuid: 'env-var-uuid',
          key: 'API_KEY',
          value: '***',
          is_buildtime: false,
          is_runtime: true,
        },
      ]);
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/applications/app-uuid/envs',
        expect.any(Object),
      );
    });

    it('should list application env vars with real_value also masked on the full projection (#159)', async () => {
      const fullEnvVar = {
        id: 1,
        uuid: 'env-var-uuid',
        key: 'API_KEY',
        value: 'secret123',
        real_value: 'secret123',
        is_buildtime: false,
        is_runtime: true,
        is_literal: true,
        is_multiline: false,
        is_preview: false,
        is_shared: false,
        is_shown_once: false,
        application_id: 1,
        created_at: '2024-01-01',
        updated_at: '2024-01-01',
      };
      mockFetch.mockResolvedValueOnce(mockResponse([fullEnvVar]));

      const result = (await client.listApplicationEnvVars('app-uuid')) as EnvironmentVariable[];

      expect(result[0].value).toBe('***');
      expect(result[0].real_value).toBe('***');
      // Metadata stays intact
      expect(result[0]).toMatchObject({
        uuid: 'env-var-uuid',
        key: 'API_KEY',
        is_buildtime: false,
        is_runtime: true,
        is_literal: true,
        is_preview: false,
        application_id: 1,
        created_at: '2024-01-01',
        updated_at: '2024-01-01',
      });
    });

    it('should list application env vars with real values when reveal=true (#159)', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse([mockEnvVar]));

      const result = await client.listApplicationEnvVars('app-uuid', { reveal: true });

      expect(result).toEqual([mockEnvVar]);
    });

    it('should list application env vars with summary, masked by default (#159)', async () => {
      const fullEnvVar = {
        id: 1,
        uuid: 'env-var-uuid',
        key: 'API_KEY',
        value: 'secret123',
        is_buildtime: false,
        is_runtime: true,
        is_literal: true,
        is_multiline: false,
        is_preview: false,
        is_shared: false,
        is_shown_once: false,
        application_id: 1,
        created_at: '2024-01-01',
        updated_at: '2024-01-01',
      };
      mockFetch.mockResolvedValueOnce(mockResponse([fullEnvVar]));

      const result = await client.listApplicationEnvVars('app-uuid', { summary: true });

      // Summary should only include uuid, key, value, is_buildtime, is_runtime,
      // is_preview — and value masked
      expect(result).toEqual([
        {
          uuid: 'env-var-uuid',
          key: 'API_KEY',
          value: '***',
          is_buildtime: false,
          is_runtime: true,
          is_preview: false,
        },
      ]);
    });

    // #291: the summary projection used to drop is_preview, leaving callers
    // unable to tell a preview variable from a production one.
    it('preserves is_preview through the summary projection (#291)', async () => {
      const previewVar = {
        id: 2,
        uuid: 'preview-env-uuid',
        key: 'API_URL',
        value: 'https://preview.example.com',
        is_buildtime: false,
        is_runtime: true,
        is_literal: false,
        is_multiline: false,
        is_preview: true,
        is_shared: false,
        is_shown_once: false,
        application_id: 1,
        created_at: '2024-01-01',
        updated_at: '2024-01-01',
      };
      mockFetch.mockResolvedValueOnce(mockResponse([previewVar]));

      const result = await client.listApplicationEnvVars('app-uuid', {
        summary: true,
        reveal: true,
      });

      expect(result).toEqual([
        {
          uuid: 'preview-env-uuid',
          key: 'API_URL',
          value: 'https://preview.example.com',
          is_buildtime: false,
          is_runtime: true,
          is_preview: true,
        },
      ]);
    });

    it('sends is_preview on create so the preview scope is reachable (#291)', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ uuid: 'env-uuid' }));

      await client.createApplicationEnvVar('app-uuid', {
        key: 'API_URL',
        value: 'https://preview.example.com',
        is_preview: true,
      });

      const body = JSON.parse((mockFetch.mock.calls[0][1] as RequestInit).body as string) as Record<
        string,
        unknown
      >;
      expect(body.is_preview).toBe(true);
    });

    it('should list application env vars with summary and reveal=true returning real values (#159)', async () => {
      const fullEnvVar = {
        id: 1,
        uuid: 'env-var-uuid',
        key: 'API_KEY',
        value: 'secret123',
        is_buildtime: false,
        is_runtime: true,
        is_literal: true,
        is_multiline: false,
        is_preview: false,
        is_shared: false,
        is_shown_once: false,
        application_id: 1,
        created_at: '2024-01-01',
        updated_at: '2024-01-01',
      };
      mockFetch.mockResolvedValueOnce(mockResponse([fullEnvVar]));

      const result = await client.listApplicationEnvVars('app-uuid', {
        summary: true,
        reveal: true,
      });

      expect(result).toEqual([
        {
          uuid: 'env-var-uuid',
          key: 'API_KEY',
          value: 'secret123',
          is_buildtime: false,
          is_runtime: true,
          is_preview: false,
        },
      ]);
    });

    it('should create application env var', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ uuid: 'new-env-uuid' }));

      const result = await client.createApplicationEnvVar('app-uuid', {
        key: 'NEW_VAR',
        value: 'new-value',
        is_buildtime: true,
      });

      expect(result).toEqual({ uuid: 'new-env-uuid' });
    });

    it('should create runtime-only env var (no Dockerfile ARG injection)', async () => {
      // Regression for #135: setting is_buildtime=false avoids multiline values
      // (PEM keys, etc.) being injected as Dockerfile ARG and breaking the build.
      mockFetch.mockResolvedValueOnce(mockResponse({ uuid: 'new-env-uuid' }));

      await client.createApplicationEnvVar('app-uuid', {
        key: 'PASSPORT_PRIVATE_KEY',
        value: '-----BEGIN PRIVATE KEY-----\nMIIE...\n-----END PRIVATE KEY-----',
        is_buildtime: false,
        is_runtime: true,
      });

      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/applications/app-uuid/envs',
        expect.objectContaining({
          method: 'POST',
          body: expect.stringContaining('"is_buildtime":false'),
        }),
      );
      const body = JSON.parse((mockFetch.mock.calls[0][1] as { body: string }).body);
      expect(body).toMatchObject({
        key: 'PASSPORT_PRIVATE_KEY',
        is_buildtime: false,
        is_runtime: true,
      });
    });

    it('should update application env var', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ message: 'Updated' }));

      const result = await client.updateApplicationEnvVar('app-uuid', {
        key: 'API_KEY',
        value: 'updated-secret',
      });

      expect(result).toEqual({ message: 'Updated' });
    });

    it('should update env var to runtime-only (flip is_buildtime=false)', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ message: 'Updated' }));

      await client.updateApplicationEnvVar('app-uuid', {
        key: 'NODE_ENV',
        value: 'production',
        is_buildtime: false,
        is_runtime: true,
      });

      const body = JSON.parse((mockFetch.mock.calls[0][1] as { body: string }).body);
      expect(body).toEqual({
        key: 'NODE_ENV',
        value: 'production',
        is_buildtime: false,
        is_runtime: true,
      });
    });

    it('should bulk update application env vars', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ message: 'Updated' }));

      const result = await client.bulkUpdateApplicationEnvVars('app-uuid', {
        data: [
          { key: 'VAR1', value: 'val1' },
          { key: 'VAR2', value: 'val2' },
        ],
      });

      expect(result).toEqual({ message: 'Updated' });
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/applications/app-uuid/envs/bulk',
        expect.objectContaining({ method: 'PATCH' }),
      );
    });

    it('should delete application env var', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ message: 'Deleted' }));

      const result = await client.deleteApplicationEnvVar('app-uuid', 'env-var-uuid');

      expect(result).toEqual({ message: 'Deleted' });
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/applications/app-uuid/envs/env-var-uuid',
        expect.objectContaining({ method: 'DELETE' }),
      );
    });
  });

  // =========================================================================
  // Database endpoints - extended coverage
  // =========================================================================
  describe('databases extended', () => {
    it('should not merge off-page resources into a paginated database list', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse([mockDatabase])).mockResolvedValueOnce(
        mockResponse([
          {
            uuid: 'off-page-db',
            name: 'off-page-database',
            type: 'standalone-postgresql',
            status: 'running:healthy',
          },
        ]),
      );

      const result = await client.listDatabases({ page: 1, per_page: 10 });

      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/databases?page=1&per_page=10',
        expect.any(Object),
      );
      expect(result).toEqual([mockDatabase]);
    });

    it('should list databases with summary', async () => {
      mockFetch
        .mockResolvedValueOnce(mockResponse([mockDatabase]))
        .mockResolvedValueOnce(mockResponse([])); // /resources — collision merge (#336)

      const result = await client.listDatabases({ summary: true });

      expect(result).toEqual([
        {
          uuid: 'db-uuid',
          name: 'test-db',
          type: 'postgresql',
          status: 'running',
          is_public: false,
        },
      ]);
    });

    it('should get a database', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse(mockDatabase));

      const result = await client.getDatabase('db-uuid');

      expect(result).toEqual(mockDatabase);
    });

    it('should update a database', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ ...mockDatabase, name: 'updated-db' }));

      const result = await client.updateDatabase('db-uuid', { name: 'updated-db' });

      expect(result.name).toBe('updated-db');
    });

    it('should delete a database', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ message: 'Deleted' }));

      const result = await client.deleteDatabase('db-uuid');

      expect(result).toEqual({ message: 'Deleted' });
    });

    it('should delete a database with options', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ message: 'Deleted' }));

      await client.deleteDatabase('db-uuid', { deleteVolumes: true, dockerCleanup: true });

      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/databases/db-uuid?delete_volumes=true&docker_cleanup=true',
        expect.objectContaining({ method: 'DELETE' }),
      );
    });

    it('should stop a database', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ message: 'Stopped' }));

      const result = await client.stopDatabase('db-uuid');

      expect(result).toEqual({ message: 'Stopped' });
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/databases/db-uuid/stop',
        expect.objectContaining({ method: 'POST' }),
      );
    });

    it('should restart a database', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ message: 'Restarted' }));

      const result = await client.restartDatabase('db-uuid');

      expect(result).toEqual({ message: 'Restarted' });
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/databases/db-uuid/restart',
        expect.objectContaining({ method: 'POST' }),
      );
    });

    it('should list database backups', async () => {
      const mockBackups = [{ uuid: 'backup-uuid', status: 'completed' }];
      mockFetch.mockResolvedValueOnce(mockResponse(mockBackups));

      const result = await client.listDatabaseBackups('db-uuid');

      expect(result).toEqual(mockBackups);
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/databases/db-uuid/backups',
        expect.any(Object),
      );
    });

    it('should get a database backup', async () => {
      const mockBackup = { uuid: 'backup-uuid', enabled: true, frequency: '0 0 * * *' };
      mockFetch.mockResolvedValueOnce(mockResponse(mockBackup));

      const result = await client.getDatabaseBackup('db-uuid', 'backup-uuid');

      expect(result).toEqual(mockBackup);
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/databases/db-uuid/backups/backup-uuid',
        expect.any(Object),
      );
    });

    it('should create a database backup', async () => {
      const mockBackup = { uuid: 'backup-uuid', frequency: '0 0 * * *', enabled: true };
      mockFetch.mockResolvedValueOnce(mockResponse(mockBackup));

      const result = await client.createDatabaseBackup('db-uuid', {
        frequency: '0 0 * * *',
        enabled: true,
        save_s3: true,
        s3_storage_uuid: 'storage-uuid',
        database_backup_retention_days_locally: 7,
        database_backup_retention_days_s3: 7,
      });

      expect(result).toEqual(mockBackup);
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/databases/db-uuid/backups',
        expect.objectContaining({ method: 'POST' }),
      );
    });

    it('should update a database backup', async () => {
      const mockData = { message: 'Backup updated' };
      mockFetch.mockResolvedValueOnce(mockResponse(mockData));

      const result = await client.updateDatabaseBackup('db-uuid', 'backup-uuid', {
        enabled: false,
        frequency: '0 2 * * *',
      });

      expect(result).toEqual(mockData);
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/databases/db-uuid/backups/backup-uuid',
        expect.objectContaining({ method: 'PATCH' }),
      );
    });

    it('should delete a database backup', async () => {
      const mockData = { message: 'Backup deleted' };
      mockFetch.mockResolvedValueOnce(mockResponse(mockData));

      const result = await client.deleteDatabaseBackup('db-uuid', 'backup-uuid');

      expect(result).toEqual(mockData);
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/databases/db-uuid/backups/backup-uuid',
        expect.objectContaining({ method: 'DELETE' }),
      );
    });

    it('should list backup executions', async () => {
      const mockExecutions = [{ uuid: 'exec-uuid', status: 'success' }];
      mockFetch.mockResolvedValueOnce(mockResponse(mockExecutions));

      const result = await client.listBackupExecutions('db-uuid', 'backup-uuid');

      expect(result).toEqual(mockExecutions);
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/databases/db-uuid/backups/backup-uuid/executions',
        expect.any(Object),
      );
    });

    it('should get a backup execution', async () => {
      const mockExecution = { uuid: 'exec-uuid', status: 'success', size: 1024 };
      mockFetch.mockResolvedValueOnce(mockResponse(mockExecution));

      const result = await client.getBackupExecution('db-uuid', 'backup-uuid', 'exec-uuid');

      expect(result).toEqual(mockExecution);
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/databases/db-uuid/backups/backup-uuid/executions/exec-uuid',
        expect.any(Object),
      );
    });

    it('should create a PostgreSQL database', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ uuid: 'pg-uuid' }));

      const result = await client.createPostgresql({
        server_uuid: 'server-uuid',
        project_uuid: 'project-uuid',
        environment_name: 'production',
        postgres_user: 'myuser',
        postgres_db: 'mydb',
      });

      expect(result).toEqual({ uuid: 'pg-uuid' });
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/databases/postgresql',
        expect.objectContaining({ method: 'POST' }),
      );
    });

    it('should create a MySQL database', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ uuid: 'mysql-uuid' }));

      const result = await client.createMysql({
        server_uuid: 'server-uuid',
        project_uuid: 'project-uuid',
        mysql_user: 'myuser',
        mysql_database: 'mydb',
      });

      expect(result).toEqual({ uuid: 'mysql-uuid' });
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/databases/mysql',
        expect.objectContaining({ method: 'POST' }),
      );
    });

    it('should create a MariaDB database', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ uuid: 'mariadb-uuid' }));

      const result = await client.createMariadb({
        server_uuid: 'server-uuid',
        project_uuid: 'project-uuid',
      });

      expect(result).toEqual({ uuid: 'mariadb-uuid' });
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/databases/mariadb',
        expect.objectContaining({ method: 'POST' }),
      );
    });

    it('should create a MongoDB database', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ uuid: 'mongo-uuid' }));

      const result = await client.createMongodb({
        server_uuid: 'server-uuid',
        project_uuid: 'project-uuid',
        mongo_initdb_root_username: 'admin',
      });

      expect(result).toEqual({ uuid: 'mongo-uuid' });
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/databases/mongodb',
        expect.objectContaining({ method: 'POST' }),
      );
    });

    it('should create a Redis database', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ uuid: 'redis-uuid' }));

      const result = await client.createRedis({
        server_uuid: 'server-uuid',
        project_uuid: 'project-uuid',
        redis_password: 'secret',
      });

      expect(result).toEqual({ uuid: 'redis-uuid' });
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/databases/redis',
        expect.objectContaining({ method: 'POST' }),
      );
    });

    it('should create a KeyDB database', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ uuid: 'keydb-uuid' }));

      const result = await client.createKeydb({
        server_uuid: 'server-uuid',
        project_uuid: 'project-uuid',
      });

      expect(result).toEqual({ uuid: 'keydb-uuid' });
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/databases/keydb',
        expect.objectContaining({ method: 'POST' }),
      );
    });

    it('should create a ClickHouse database', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ uuid: 'clickhouse-uuid' }));

      const result = await client.createClickhouse({
        server_uuid: 'server-uuid',
        project_uuid: 'project-uuid',
        clickhouse_admin_user: 'admin',
      });

      expect(result).toEqual({ uuid: 'clickhouse-uuid' });
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/databases/clickhouse',
        expect.objectContaining({ method: 'POST' }),
      );
    });

    it('should create a Dragonfly database', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ uuid: 'dragonfly-uuid' }));

      const result = await client.createDragonfly({
        server_uuid: 'server-uuid',
        project_uuid: 'project-uuid',
        dragonfly_password: 'secret',
      });

      expect(result).toEqual({ uuid: 'dragonfly-uuid' });
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/databases/dragonfly',
        expect.objectContaining({ method: 'POST' }),
      );
    });
  });

  // =========================================================================
  // Service endpoints - extended coverage
  // =========================================================================
  describe('services extended', () => {
    it('should list services with pagination', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse([mockService]));

      await client.listServices({ page: 2, per_page: 5 });

      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/services?page=2&per_page=5',
        expect.any(Object),
      );
    });

    it('should list services with summary', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse([mockService]));

      const result = await client.listServices({ summary: true });

      expect(result).toEqual([
        {
          uuid: 'test-uuid',
          name: 'test-service',
          type: 'code-server',
          status: 'running',
          domains: ['test.example.com'],
        },
      ]);
    });

    it('should update a service', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ ...mockService, name: 'updated-service' }));

      const result = await client.updateService('test-uuid', { name: 'updated-service' });

      expect(result.name).toBe('updated-service');
    });

    it('should auto base64-encode docker_compose_raw in updateService', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse(mockService));

      const rawYaml = 'services:\n  app:\n    image: nginx';
      await client.updateService('test-uuid', { docker_compose_raw: rawYaml });

      const callBody = JSON.parse(mockFetch.mock.calls[0][1]?.body as string);
      expect(callBody.docker_compose_raw).toBe(Buffer.from(rawYaml, 'utf-8').toString('base64'));
    });

    it('should start a service', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ message: 'Started' }));

      const result = await client.startService('test-uuid');

      expect(result).toEqual({ message: 'Started' });
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/services/test-uuid/start',
        expect.objectContaining({ method: 'POST' }),
      );
    });

    it('should stop a service', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ message: 'Stopped' }));

      const result = await client.stopService('test-uuid');

      expect(result).toEqual({ message: 'Stopped' });
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/services/test-uuid/stop',
        expect.objectContaining({ method: 'POST' }),
      );
    });

    it('should restart a service', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ message: 'Restarted' }));

      const result = await client.restartService('test-uuid');

      expect(result).toEqual({ message: 'Restarted' });
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/services/test-uuid/restart',
        expect.objectContaining({ method: 'POST' }),
      );
    });

    it('should restart a service with pull_latest', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ message: 'Restarted' }));

      const result = await client.restartService('test-uuid', true);

      expect(result).toEqual({ message: 'Restarted' });
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/services/test-uuid/restart?latest=true',
        expect.objectContaining({ method: 'POST' }),
      );
    });

    it('should restart a service without pull_latest by default', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ message: 'Restarted' }));

      const result = await client.restartService('test-uuid', false);

      expect(result).toEqual({ message: 'Restarted' });
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/services/test-uuid/restart',
        expect.objectContaining({ method: 'POST' }),
      );
    });

    it('should update a service sub-application', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse(mockApplication));

      const result = await client.updateServiceApplication('svc-uuid', 'app-uuid', {
        url: 'https://example.com',
        human_name: 'My App',
      });

      expect(result).toEqual(mockApplication);
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/services/svc-uuid/applications/app-uuid',
        expect.objectContaining({ method: 'PATCH' }),
      );
      const callBody = JSON.parse(mockFetch.mock.calls[0][1]?.body as string);
      expect(callBody.url).toBe('https://example.com');
      expect(callBody.human_name).toBe('My App');
    });

    it('should update a service sub-application with force_domain_override', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse(mockApplication));

      await client.updateServiceApplication(
        'svc-uuid',
        'app-uuid',
        { url: 'https://example.com' },
        { forceDomainOverride: true },
      );

      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/services/svc-uuid/applications/app-uuid?force_domain_override=true',
        expect.objectContaining({ method: 'PATCH' }),
      );
    });

    it('should start a service sub-application', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ message: 'Started' }));

      const result = await client.startServiceApplication('svc-uuid', 'app-uuid');

      expect(result).toEqual({ message: 'Started' });
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/services/svc-uuid/applications/app-uuid/start',
        expect.objectContaining({ method: 'POST' }),
      );
    });

    it('should start a service sub-application with force and latest', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ message: 'Started' }));

      await client.startServiceApplication('svc-uuid', 'app-uuid', {
        force: true,
        latest: true,
      });

      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/services/svc-uuid/applications/app-uuid/start?force=true&latest=true',
        expect.objectContaining({ method: 'POST' }),
      );
    });

    it('should stop a service sub-application', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ message: 'Stopped' }));

      const result = await client.stopServiceApplication('svc-uuid', 'app-uuid');

      expect(result).toEqual({ message: 'Stopped' });
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/services/svc-uuid/applications/app-uuid/stop',
        expect.objectContaining({ method: 'POST' }),
      );
    });

    it('should restart a service sub-application', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ message: 'Restarted' }));

      const result = await client.restartServiceApplication('svc-uuid', 'app-uuid');

      expect(result).toEqual({ message: 'Restarted' });
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/services/svc-uuid/applications/app-uuid/restart',
        expect.objectContaining({ method: 'POST' }),
      );
    });
  });

  // =========================================================================
  // Service Environment Variables
  // =========================================================================
  describe('service environment variables', () => {
    const mockEnvVar = {
      uuid: 'svc-env-uuid',
      key: 'SVC_KEY',
      value: 'svc-value',
    };

    it('should list service env vars with values masked by default (#159)', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse([mockEnvVar]));

      const result = await client.listServiceEnvVars('test-uuid');

      // value masked, metadata (uuid, key) preserved
      expect(result).toEqual([
        {
          uuid: 'svc-env-uuid',
          key: 'SVC_KEY',
          value: '***',
        },
      ]);
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/services/test-uuid/envs',
        expect.any(Object),
      );
    });

    it('should list service env vars with real_value masked on the full projection (#159)', async () => {
      const fullEnvVar = {
        id: 1,
        uuid: 'svc-env-uuid',
        key: 'SVC_KEY',
        value: 'svc-value',
        real_value: 'svc-value',
        is_buildtime: false,
        is_runtime: true,
        is_literal: true,
        is_multiline: false,
        is_preview: false,
        is_shared: false,
        is_shown_once: false,
        service_id: 42,
        created_at: '2024-01-01',
        updated_at: '2024-01-01',
      };
      mockFetch.mockResolvedValueOnce(mockResponse([fullEnvVar]));

      const result = await client.listServiceEnvVars('test-uuid');

      expect(result[0].value).toBe('***');
      expect(result[0].real_value).toBe('***');
      expect(result[0]).toMatchObject({
        uuid: 'svc-env-uuid',
        key: 'SVC_KEY',
        is_buildtime: false,
        is_runtime: true,
        service_id: 42,
      });
    });

    it('should list service env vars with real values when reveal=true (#159)', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse([mockEnvVar]));

      const result = await client.listServiceEnvVars('test-uuid', { reveal: true });

      expect(result).toEqual([mockEnvVar]);
    });

    it('should create service env var', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ uuid: 'new-env-uuid' }));

      const result = await client.createServiceEnvVar('test-uuid', {
        key: 'NEW_SVC_VAR',
        value: 'new-value',
      });

      expect(result).toEqual({ uuid: 'new-env-uuid' });
    });

    it('should update service env var', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ message: 'Updated' }));

      const result = await client.updateServiceEnvVar('test-uuid', {
        key: 'SVC_KEY',
        value: 'updated-value',
      });

      expect(result).toEqual({ message: 'Updated' });
    });

    it('should delete service env var', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ message: 'Deleted' }));

      const result = await client.deleteServiceEnvVar('test-uuid', 'svc-env-uuid');

      expect(result).toEqual({ message: 'Deleted' });
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/services/test-uuid/envs/svc-env-uuid',
        expect.objectContaining({ method: 'DELETE' }),
      );
    });
  });

  // =========================================================================
  // Deployment endpoints - extended coverage
  // =========================================================================
  describe('deployments extended', () => {
    it('should list deployments with pagination', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse([mockDeployment]));

      await client.listDeployments({ page: 1, per_page: 25 });

      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/deployments?page=1&per_page=25',
        expect.any(Object),
      );
    });

    it('should list deployments with summary', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse([mockDeployment]));

      const result = await client.listDeployments({ summary: true });

      expect(result).toEqual([
        {
          uuid: 'dep-uuid',
          deployment_uuid: 'dep-123',
          application_name: 'test-app',
          status: 'finished',
          created_at: '2024-01-01',
        },
      ]);
    });

    it('should get a deployment (essential by default, no logs)', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse(mockDeployment));

      const result = await client.getDeployment('dep-uuid');

      // By default, returns DeploymentEssential without logs
      expect(result).toEqual({
        uuid: 'dep-uuid',
        deployment_uuid: 'dep-123',
        application_uuid: undefined,
        application_name: 'test-app',
        server_name: undefined,
        status: 'finished',
        commit: undefined,
        force_rebuild: false,
        is_webhook: false,
        is_api: true,
        created_at: '2024-01-01',
        updated_at: '2024-01-01',
        logs_available: false,
        logs_info: undefined,
      });
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/deployments/dep-uuid',
        expect.any(Object),
      );
    });

    it('should get a deployment with logs when includeLogs is true, still projected through essential', async () => {
      const deploymentWithLogs = {
        ...mockDeployment,
        logs: 'Build started...',
        // Simulate raw upstream fields that must never leak through.
        application: { docker_compose: 'raw compose', manual_webhook_secret_github: 'whsec' },
        destination: { server: { settings: { sentinel_token: 'sentinel-secret' } } },
      };
      mockFetch.mockResolvedValueOnce(mockResponse(deploymentWithLogs));

      const result = await client.getDeployment('dep-uuid', { includeLogs: true });

      // With includeLogs: true, logs are attached to the essential projection —
      // raw upstream fields (application/server graph, secrets, id) never leak.
      expect(result).toEqual({
        uuid: 'dep-uuid',
        deployment_uuid: 'dep-123',
        application_uuid: undefined,
        application_name: 'test-app',
        server_name: undefined,
        status: 'finished',
        commit: undefined,
        force_rebuild: false,
        is_webhook: false,
        is_api: true,
        created_at: '2024-01-01',
        updated_at: '2024-01-01',
        logs_available: true,
        logs_info: 'Logs available (16 chars). Use lines param to retrieve.',
        logs: 'Build started...',
      });
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/deployments/dep-uuid',
        expect.any(Object),
      );
    });

    it('should include logs_info when deployment has logs but includeLogs is false', async () => {
      const deploymentWithLogs = { ...mockDeployment, logs: 'Build started...' };
      mockFetch.mockResolvedValueOnce(mockResponse(deploymentWithLogs));

      const result = await client.getDeployment('dep-uuid');

      // Should have logs_info indicating logs are available
      expect(result).toMatchObject({
        uuid: 'dep-uuid',
        logs_available: true,
        logs_info: 'Logs available (16 chars). Use lines param to retrieve.',
      });
    });

    it('should list application deployments as essential by default (no logs)', async () => {
      const withLogs = { ...mockDeployment, logs: 'x'.repeat(30000) };
      // Real Coolify wraps the list in an envelope: { count, deployments: [...] }
      mockFetch.mockResolvedValueOnce(mockResponse({ count: 1, deployments: [withLogs] }));

      const result = await client.listApplicationDeployments('app-uuid');

      expect(result.count).toBe(1);
      expect(result.deployments).toHaveLength(1);
      const [first] = result.deployments as Array<{
        logs?: unknown;
        logs_available?: boolean;
        id?: unknown;
      }>;
      // Essential projection: no raw logs, but a `logs_available` breadcrumb.
      expect(first.logs).toBeUndefined();
      expect(first.logs_available).toBe(true);
      // Essential also drops fields like `id`
      expect(first.id).toBeUndefined();
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/deployments/applications/app-uuid',
        expect.any(Object),
      );
    });

    it('should paginate application deployments with Coolify skip and take parameters', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ count: 25, deployments: [] }));

      await client.listApplicationDeployments('app-uuid', { page: 2, perPage: 10 });

      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/deployments/applications/app-uuid?skip=10&take=10',
        expect.any(Object),
      );
    });

    it('should attach logs to the essential projection when includeLogs is true (never the raw object)', async () => {
      const withLogs = {
        ...mockDeployment,
        logs: 'build log stream',
        application: { docker_compose: 'raw compose' },
        destination: { server: { settings: { sentinel_token: 'sentinel-secret' } } },
      };
      mockFetch.mockResolvedValueOnce(mockResponse({ count: 1, deployments: [withLogs] }));

      const result = await client.listApplicationDeployments('app-uuid', { includeLogs: true });

      expect(result.count).toBe(1);
      expect(result.deployments).toHaveLength(1);
      const [first] = result.deployments;
      expect(first.logs).toBe('build log stream');
      expect(first).not.toHaveProperty('application');
      expect(first).not.toHaveProperty('destination');
      expect(first).not.toHaveProperty('id');
    });

    it('should tolerate a malformed envelope (missing deployments array)', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({}));

      const result = await client.listApplicationDeployments('app-uuid');

      expect(result).toEqual({ count: 0, deployments: [] });
    });
  });

  // =========================================================================
  // Team endpoints - extended coverage
  // =========================================================================
  describe('teams extended', () => {
    it('should get a team by id', async () => {
      const mockTeam = { id: 1, name: 'team-one', personal_team: false };
      mockFetch.mockResolvedValueOnce(mockResponse(mockTeam));

      const result = await client.getTeam(1);

      expect(result).toEqual(mockTeam);
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/teams/1',
        expect.any(Object),
      );
    });

    it('should get team members', async () => {
      const mockMembers = [{ id: 1, name: 'User One', email: 'user@example.com' }];
      mockFetch.mockResolvedValueOnce(mockResponse(mockMembers));

      const result = await client.getTeamMembers(1);

      expect(result).toEqual(mockMembers);
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/teams/1/members',
        expect.any(Object),
      );
    });

    it('should get current team members', async () => {
      const mockMembers = [{ id: 1, name: 'Current User', email: 'current@example.com' }];
      mockFetch.mockResolvedValueOnce(mockResponse(mockMembers));

      const result = await client.getCurrentTeamMembers();

      expect(result).toEqual(mockMembers);
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/teams/current/members',
        expect.any(Object),
      );
    });
  });

  // =========================================================================
  // Private Key endpoints - extended coverage
  // =========================================================================
  describe('private keys extended', () => {
    const mockPrivateKey = {
      uuid: 'key-uuid',
      name: 'my-key',
      fingerprint: 'SHA256:xxx',
    };

    it('should get a private key', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse(mockPrivateKey));

      const result = await client.getPrivateKey('key-uuid');

      expect(result).toEqual(mockPrivateKey);
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/security/keys/key-uuid',
        expect.any(Object),
      );
    });

    it('should update a private key', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ ...mockPrivateKey, name: 'updated-key' }));

      const result = await client.updatePrivateKey('key-uuid', { name: 'updated-key' });

      expect(result.name).toBe('updated-key');
    });

    it('should delete a private key', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ message: 'Deleted' }));

      const result = await client.deletePrivateKey('key-uuid');

      expect(result).toEqual({ message: 'Deleted' });
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/security/keys/key-uuid',
        expect.objectContaining({ method: 'DELETE' }),
      );
    });
  });

  // =========================================================================
  // Cloud Token endpoints
  // =========================================================================
  describe('cloud tokens', () => {
    const mockCloudToken = {
      uuid: 'token-uuid',
      name: 'hetzner-token',
      provider: 'hetzner',
    };

    it('should list cloud tokens', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse([mockCloudToken]));

      const result = await client.listCloudTokens();

      expect(result).toEqual([mockCloudToken]);
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/cloud-tokens',
        expect.any(Object),
      );
    });

    it('should get a cloud token', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse(mockCloudToken));

      const result = await client.getCloudToken('token-uuid');

      expect(result).toEqual(mockCloudToken);
    });

    it('should create a cloud token', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ uuid: 'new-token-uuid' }));

      const result = await client.createCloudToken({
        name: 'new-token',
        provider: 'digitalocean',
        token: 'do-token-value',
      });

      expect(result).toEqual({ uuid: 'new-token-uuid' });
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/cloud-tokens',
        expect.objectContaining({ method: 'POST' }),
      );
    });

    it('should update a cloud token', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ ...mockCloudToken, name: 'updated-token' }));

      const result = await client.updateCloudToken('token-uuid', { name: 'updated-token' });

      expect(result.name).toBe('updated-token');
    });

    it('should delete a cloud token', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ message: 'Deleted' }));

      const result = await client.deleteCloudToken('token-uuid');

      expect(result).toEqual({ message: 'Deleted' });
    });

    it('should validate a cloud token', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ valid: true }));

      const result = await client.validateCloudToken('token-uuid');

      expect(result).toEqual({ valid: true });
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/cloud-tokens/token-uuid/validate',
        expect.objectContaining({ method: 'POST' }),
      );
    });
  });

  // =========================================================================
  // Health & Version
  // =========================================================================
  describe('health and version', () => {
    it('should get version', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () => 'v4.0.0-beta.123',
      } as Response);

      const result = await client.getVersion();

      expect(result).toEqual({ version: 'v4.0.0-beta.123' });
    });

    it('should cache version after first call', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () => 'v4.0.0-beta.462',
      } as Response);

      const first = await client.getVersion();
      const second = await client.getVersion();

      expect(first).toEqual({ version: 'v4.0.0-beta.462' });
      expect(second).toEqual({ version: 'v4.0.0-beta.462' });
      // Only one fetch call — second was served from cache
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    it('should return null from getCachedVersion before first call', () => {
      expect(client.getCachedVersion()).toBeNull();
    });

    it('should return version from getCachedVersion after first call', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () => 'v4.0.0-beta.462',
      } as Response);

      await client.getVersion();
      expect(client.getCachedVersion()).toBe('v4.0.0-beta.462');
    });

    it('should not cache version on error and retry on next call', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 500,
        statusText: 'Internal Server Error',
      } as Response);

      await expect(client.getVersion()).rejects.toThrow();
      expect(client.getCachedVersion()).toBeNull();

      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () => 'v4.0.0-beta.462',
      } as Response);

      const result = await client.getVersion();
      expect(result).toEqual({ version: 'v4.0.0-beta.462' });
    });

    it('should handle version errors', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 401,
        statusText: 'Unauthorized',
      } as Response);

      await expect(client.getVersion()).rejects.toThrow('HTTP 401: Unauthorized');
    });

    it('should use default lines for getApplicationLogs', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse('log output'));

      await client.getApplicationLogs('app-uuid');

      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/applications/app-uuid/logs?lines=100',
        expect.any(Object),
      );
    });

    it('should use default force=false for deployByTagOrUuid', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ message: 'Deployed' }));

      await client.deployByTagOrUuid('my-tag');

      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/deploy?tag=my-tag&force=false',
        expect.any(Object),
      );
    });
  });

  // ===========================================================================
  // Database Backup Tests
  // ===========================================================================
  describe('Database Backups', () => {
    const mockBackups = [
      {
        id: 1,
        uuid: 'backup-uuid-1',
        database_id: 1,
        database_type: 'postgresql',
        database_uuid: 'db-uuid',
        enabled: true,
        frequency: '0 0 * * *',
        save_s3: false,
        created_at: '2024-01-01',
        updated_at: '2024-01-01',
      },
    ];

    const mockExecutions = [
      {
        id: 1,
        uuid: 'exec-uuid-1',
        scheduled_database_backup_id: 1,
        status: 'success',
        message: 'Backup completed',
        size: 1024,
        filename: 'backup-20240101.sql',
        created_at: '2024-01-01',
        updated_at: '2024-01-01',
      },
    ];

    it('should list database backups', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse(mockBackups));

      const result = await client.listDatabaseBackups('db-uuid');

      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/databases/db-uuid/backups',
        expect.any(Object),
      );
      expect(result).toEqual(mockBackups);
    });

    it('should get a specific database backup', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse(mockBackups[0]));

      const result = await client.getDatabaseBackup('db-uuid', 'backup-uuid-1');

      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/databases/db-uuid/backups/backup-uuid-1',
        expect.any(Object),
      );
      expect(result).toEqual(mockBackups[0]);
    });

    it('should list backup executions', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse(mockExecutions));

      const result = await client.listBackupExecutions('db-uuid', 'backup-uuid-1');

      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/databases/db-uuid/backups/backup-uuid-1/executions',
        expect.any(Object),
      );
      expect(result).toEqual(mockExecutions);
    });

    it('should get a specific backup execution', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse(mockExecutions[0]));

      const result = await client.getBackupExecution('db-uuid', 'backup-uuid-1', 'exec-uuid-1');

      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/databases/db-uuid/backups/backup-uuid-1/executions/exec-uuid-1',
        expect.any(Object),
      );
      expect(result).toEqual(mockExecutions[0]);
    });
  });

  // ===========================================================================
  // Deployment Control Tests
  // ===========================================================================
  describe('Deployment Control', () => {
    it('should cancel a deployment', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ message: 'Deployment cancelled' }));

      const result = await client.cancelDeployment('deploy-uuid');

      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/deployments/deploy-uuid/cancel',
        expect.objectContaining({ method: 'POST' }),
      );
      expect(result).toEqual({ message: 'Deployment cancelled' });
    });
  });

  // ===========================================================================
  // Smart Lookup Tests
  // ===========================================================================
  describe('Smart Lookup', () => {
    describe('resolveApplicationUuid', () => {
      const mockApps = [
        {
          id: 1,
          uuid: 'app-uuid-1',
          name: 'shop-frontend',
          status: 'running',
          fqdn: 'https://shop.example.com',
          created_at: '2024-01-01',
          updated_at: '2024-01-01',
        },
        {
          id: 2,
          uuid: 'app-uuid-2',
          name: 'my-api',
          status: 'running',
          fqdn: 'https://api.example.com',
          created_at: '2024-01-01',
          updated_at: '2024-01-01',
        },
      ];

      it('should return UUID directly if it looks like a UUID', async () => {
        // UUIDs are alphanumeric, 20+ chars - no API call should be made
        const result = await client.resolveApplicationUuid('xs0sgs4gog044s4k4c88kgsc');
        expect(result).toBe('xs0sgs4gog044s4k4c88kgsc');
        expect(mockFetch).not.toHaveBeenCalled();
      });

      it('should find application by name', async () => {
        mockFetch.mockResolvedValueOnce(mockResponse(mockApps));

        const result = await client.resolveApplicationUuid('shop-frontend');

        expect(result).toBe('app-uuid-1');
      });

      it('should find application by partial name (case-insensitive)', async () => {
        mockFetch.mockResolvedValueOnce(mockResponse(mockApps));

        const result = await client.resolveApplicationUuid('Shop-Front');

        expect(result).toBe('app-uuid-1');
      });

      it('should find application by domain', async () => {
        mockFetch.mockResolvedValueOnce(mockResponse(mockApps));

        const result = await client.resolveApplicationUuid('shop.example.com');

        expect(result).toBe('app-uuid-1');
      });

      it('should find application by partial domain', async () => {
        mockFetch.mockResolvedValueOnce(mockResponse(mockApps));

        const result = await client.resolveApplicationUuid('api.example.com');

        expect(result).toBe('app-uuid-2');
      });

      it('should throw error if no application found', async () => {
        mockFetch.mockResolvedValueOnce(mockResponse(mockApps));

        await expect(client.resolveApplicationUuid('nonexistent')).rejects.toThrow(
          'No application found matching "nonexistent"',
        );
      });

      it('should throw error if multiple applications match', async () => {
        const multiMatchApps = [
          { ...mockApps[0], name: 'test-app-1' },
          { ...mockApps[1], name: 'test-app-2' },
        ];
        mockFetch.mockResolvedValueOnce(mockResponse(multiMatchApps));

        await expect(client.resolveApplicationUuid('test-app')).rejects.toThrow(
          'Multiple applications match',
        );
      });

      it('should let an exact FQDN match win over substring multi-matches (#336)', async () => {
        // Before the exact pass, "api.example.com" hit both apps as a
        // substring and errored with a disambiguation prompt.
        const apps = [
          { ...mockApps[1], uuid: 'app-prod', fqdn: 'https://api.example.com' },
          {
            ...mockApps[1],
            uuid: 'app-staging',
            name: 'my-api-staging',
            fqdn: 'https://api.example.com.staging.example.dev',
          },
        ];
        mockFetch.mockResolvedValueOnce(mockResponse(apps));

        const result = await client.resolveApplicationUuid('api.example.com');

        expect(result).toBe('app-prod');
      });

      it('should match an exact FQDN entry inside a comma-separated fqdn list', async () => {
        const apps = [
          {
            ...mockApps[0],
            uuid: 'app-multi',
            // Trailing comma leaves an empty entry, which must never match.
            fqdn: 'https://shop.example.com,https://www.shop.example.com,',
          },
          { ...mockApps[1], uuid: 'app-other', fqdn: 'https://www.shop.example.com.mirror.dev' },
        ];
        mockFetch.mockResolvedValueOnce(mockResponse(apps));

        const result = await client.resolveApplicationUuid('www.shop.example.com');

        expect(result).toBe('app-multi');
      });

      it('should let an exact name match win over substring multi-matches', async () => {
        const apps = [
          { ...mockApps[0], uuid: 'app-api', name: 'api', fqdn: null },
          { ...mockApps[1], uuid: 'app-api-worker', name: 'api-worker', fqdn: null },
        ];
        mockFetch.mockResolvedValueOnce(mockResponse(apps));

        const result = await client.resolveApplicationUuid('api');

        expect(result).toBe('app-api');
      });

      it('should still disambiguate when several apps match exactly', async () => {
        const apps = [
          { ...mockApps[0], uuid: 'app-1', name: 'api', fqdn: null },
          { ...mockApps[1], uuid: 'app-2', name: 'API', fqdn: null },
        ];
        mockFetch.mockResolvedValueOnce(mockResponse(apps));

        await expect(client.resolveApplicationUuid('api')).rejects.toThrow(
          'Multiple applications match',
        );
      });
    });

    describe('resolveServerUuid', () => {
      const mockServers = [
        {
          id: 1,
          uuid: 'server-uuid-1',
          name: 'coolify-apps',
          ip: '192.168.1.100',
          user: 'root',
          port: 22,
          created_at: '2024-01-01',
          updated_at: '2024-01-01',
        },
        {
          id: 2,
          uuid: 'server-uuid-2',
          name: 'production-db',
          ip: '10.0.0.50',
          user: 'root',
          port: 22,
          created_at: '2024-01-01',
          updated_at: '2024-01-01',
        },
      ];

      it('should return UUID directly if it looks like a UUID', async () => {
        const result = await client.resolveServerUuid('ggkk8w4c08gw48oowsg4g0oc');
        expect(result).toBe('ggkk8w4c08gw48oowsg4g0oc');
        expect(mockFetch).not.toHaveBeenCalled();
      });

      it('should find server by name', async () => {
        mockFetch.mockResolvedValueOnce(mockResponse(mockServers));

        const result = await client.resolveServerUuid('coolify-apps');

        expect(result).toBe('server-uuid-1');
      });

      it('should find server by partial name (case-insensitive)', async () => {
        mockFetch.mockResolvedValueOnce(mockResponse(mockServers));

        const result = await client.resolveServerUuid('Coolify');

        expect(result).toBe('server-uuid-1');
      });

      it('should find server by IP address', async () => {
        mockFetch.mockResolvedValueOnce(mockResponse(mockServers));

        const result = await client.resolveServerUuid('192.168.1.100');

        expect(result).toBe('server-uuid-1');
      });

      it('should find server by partial IP', async () => {
        mockFetch.mockResolvedValueOnce(mockResponse(mockServers));

        const result = await client.resolveServerUuid('10.0.0');

        expect(result).toBe('server-uuid-2');
      });

      it('should throw error if no server found', async () => {
        mockFetch.mockResolvedValueOnce(mockResponse(mockServers));

        await expect(client.resolveServerUuid('nonexistent')).rejects.toThrow(
          'No server found matching "nonexistent"',
        );
      });

      it('should throw error if multiple servers match', async () => {
        const multiMatchServers = [
          { ...mockServers[0], name: 'prod-server-1' },
          { ...mockServers[1], name: 'prod-server-2' },
        ];
        mockFetch.mockResolvedValueOnce(mockResponse(multiMatchServers));

        await expect(client.resolveServerUuid('prod-server')).rejects.toThrow(
          'Multiple servers match',
        );
      });

      it('should let an exact IP match win over substring multi-matches (#336)', async () => {
        // "10.0.0.5" is a substring of "10.0.0.50" — without the exact pass
        // this errored with a disambiguation prompt.
        const servers = [
          { ...mockServers[1], uuid: 'server-a', ip: '10.0.0.5' },
          { ...mockServers[1], uuid: 'server-b', ip: '10.0.0.50' },
        ];
        mockFetch.mockResolvedValueOnce(mockResponse(servers));

        const result = await client.resolveServerUuid('10.0.0.5');

        expect(result).toBe('server-a');
      });

      it('should let an exact name match win over substring multi-matches', async () => {
        const servers = [
          { ...mockServers[0], uuid: 'server-a', name: 'prod' },
          { ...mockServers[1], uuid: 'server-b', name: 'prod-db' },
        ];
        mockFetch.mockResolvedValueOnce(mockResponse(servers));

        const result = await client.resolveServerUuid('prod');

        expect(result).toBe('server-a');
      });
    });
  });

  // ===========================================================================
  // Diagnostic Methods Tests
  // ===========================================================================
  describe('Diagnostic Methods', () => {
    describe('diagnoseApplication', () => {
      // Use UUID-like format that matches the isLikelyUuid check
      const testAppUuid = 'app0uuid0test0001234567';
      const mockApp = {
        id: 1,
        uuid: testAppUuid,
        name: 'test-app',
        status: 'running:healthy',
        fqdn: 'https://test.com',
        git_repository: 'org/repo',
        git_branch: 'main',
        created_at: '2024-01-01',
        updated_at: '2024-01-01',
      };

      const mockLogs = 'Log line 1\nLog line 2\nLog line 3';

      const mockEnvVars = [
        {
          id: 1,
          uuid: 'env-1',
          key: 'DATABASE_URL',
          value: 'postgres://...',
          is_buildtime: false,
          is_runtime: true,
        },
        {
          id: 2,
          uuid: 'env-2',
          key: 'NODE_ENV',
          value: 'production',
          is_buildtime: true,
          is_runtime: true,
        },
      ];

      const mockDeployments = [
        {
          id: 1,
          uuid: 'deploy-1',
          deployment_uuid: 'deploy-1',
          status: 'finished',
          force_rebuild: false,
          is_webhook: false,
          is_api: false,
          restart_only: false,
          created_at: '2024-01-01',
          updated_at: '2024-01-01',
        },
        {
          id: 2,
          uuid: 'deploy-2',
          deployment_uuid: 'deploy-2',
          status: 'finished',
          force_rebuild: false,
          is_webhook: false,
          is_api: false,
          restart_only: false,
          created_at: '2024-01-02',
          updated_at: '2024-01-02',
        },
      ];

      it('should aggregate all application data successfully', async () => {
        mockFetch
          .mockResolvedValueOnce(mockResponse(mockApp))
          .mockResolvedValueOnce(mockResponse(mockLogs))
          .mockResolvedValueOnce(mockResponse(mockEnvVars))
          .mockResolvedValueOnce(
            mockResponse({ count: mockDeployments.length, deployments: mockDeployments }),
          );

        const result = await client.diagnoseApplication(testAppUuid);

        expect(result.application).toEqual({
          uuid: testAppUuid,
          name: 'test-app',
          status: 'running:healthy',
          fqdn: 'https://test.com',
          git_repository: 'org/repo',
          git_branch: 'main',
        });
        expect(result.health.status).toBe('healthy');
        expect(result.logs).toBe(mockLogs);
        expect(result.environment_variables.count).toBe(2);
        expect(result.environment_variables.distinct_keys).toBe(2);
        expect(result.environment_variables.production_count).toBe(2);
        expect(result.environment_variables.preview_count).toBe(0);
        expect(result.environment_variables.variables).toEqual([
          { key: 'DATABASE_URL', is_buildtime: false, is_runtime: true, is_preview: false },
          { key: 'NODE_ENV', is_buildtime: true, is_runtime: true, is_preview: false },
        ]);
        expect(result.recent_deployments).toHaveLength(2);
        expect(result.errors).toBeUndefined();
      });

      it('should apply default flags when env var omits is_buildtime/is_runtime', async () => {
        // Hits the `?? false` / `?? true` fallback branches in the diagnose mapping
        // for legacy Coolify responses that don't carry both flags explicitly.
        const envVarsMissingFlags = [
          { id: 1, uuid: 'env-1', key: 'LEGACY_VAR', value: 'x' } as unknown as EnvironmentVariable,
        ];
        mockFetch
          .mockResolvedValueOnce(mockResponse(mockApp))
          .mockResolvedValueOnce(mockResponse(mockLogs))
          .mockResolvedValueOnce(mockResponse(envVarsMissingFlags))
          .mockResolvedValueOnce(mockResponse({ count: 0, deployments: [] }));

        const result = await client.diagnoseApplication(testAppUuid);

        expect(result.environment_variables.variables).toEqual([
          { key: 'LEGACY_VAR', is_buildtime: false, is_runtime: true, is_preview: false },
        ]);
      });

      it('should separate preview twins from production vars instead of a doubled flat count', async () => {
        // Coolify auto-creates a preview twin for every production env var and
        // GET /envs returns both scopes merged (#336). The raw count stays
        // honest, distinct_keys/preview_count make the doubling readable, and
        // no row is deduped away — deleting a twin destroys preview config.
        const twinnedEnvVars = [
          { id: 1, uuid: 'env-1', key: 'DATABASE_URL', value: 'x', is_preview: false },
          { id: 2, uuid: 'env-2', key: 'DATABASE_URL', value: 'x', is_preview: true },
          { id: 3, uuid: 'env-3', key: 'NODE_ENV', value: 'production', is_preview: false },
          { id: 4, uuid: 'env-4', key: 'NODE_ENV', value: 'production', is_preview: true },
        ];
        mockFetch
          .mockResolvedValueOnce(mockResponse(mockApp))
          .mockResolvedValueOnce(mockResponse(mockLogs))
          .mockResolvedValueOnce(mockResponse(twinnedEnvVars))
          .mockResolvedValueOnce(mockResponse({ count: 0, deployments: [] }));

        const result = await client.diagnoseApplication(testAppUuid);

        expect(result.environment_variables.count).toBe(4);
        expect(result.environment_variables.distinct_keys).toBe(2);
        expect(result.environment_variables.production_count).toBe(2);
        expect(result.environment_variables.preview_count).toBe(2);
        expect(result.environment_variables.variables.filter((v) => v.is_preview)).toHaveLength(2);
      });

      it('should detect unhealthy application status', async () => {
        const unhealthyApp = { ...mockApp, status: 'exited:unhealthy' };
        mockFetch
          .mockResolvedValueOnce(mockResponse(unhealthyApp))
          .mockResolvedValueOnce(mockResponse(mockLogs))
          .mockResolvedValueOnce(mockResponse(mockEnvVars))
          .mockResolvedValueOnce(mockResponse({ count: 0, deployments: [] }));

        const result = await client.diagnoseApplication(testAppUuid);

        expect(result.health.status).toBe('unhealthy');
        expect(result.health.issues).toContain('Status: exited:unhealthy');
      });

      it('should detect failed deployments as issues', async () => {
        const failedDeployments = [
          { ...mockDeployments[0], status: 'failed' },
          { ...mockDeployments[1], status: 'failed' },
        ];
        mockFetch
          .mockResolvedValueOnce(mockResponse(mockApp))
          .mockResolvedValueOnce(mockResponse(mockLogs))
          .mockResolvedValueOnce(mockResponse(mockEnvVars))
          .mockResolvedValueOnce(
            mockResponse({ count: failedDeployments.length, deployments: failedDeployments }),
          );

        const result = await client.diagnoseApplication(testAppUuid);

        expect(result.health.issues).toContain('2 failed deployment(s) in last 5');
      });

      it('should flag stale code when app is running but the latest deployment failed', async () => {
        const staleDeployments = [
          { ...mockDeployments[0], uuid: 'deploy-latest', status: 'failed' },
          { ...mockDeployments[1], status: 'finished' },
        ];
        mockFetch
          .mockResolvedValueOnce(mockResponse(mockApp)) // status: running:healthy
          .mockResolvedValueOnce(mockResponse(mockLogs))
          .mockResolvedValueOnce(mockResponse(mockEnvVars))
          .mockResolvedValueOnce(
            mockResponse({ count: staleDeployments.length, deployments: staleDeployments }),
          );

        const result = await client.diagnoseApplication(testAppUuid);

        expect(result.health.status).toBe('unhealthy');
        expect(result.health.issues).toContain(
          'Running container predates the last (failed) deployment (deploy-latest) — the app is serving stale code. Use the deployment tool (action: get, uuid: deploy-latest, lines) to see why it failed.',
        );
      });

      it('should not flag stale code when the latest deployment succeeded', async () => {
        mockFetch
          .mockResolvedValueOnce(mockResponse(mockApp))
          .mockResolvedValueOnce(mockResponse(mockLogs))
          .mockResolvedValueOnce(mockResponse(mockEnvVars))
          .mockResolvedValueOnce(
            mockResponse({ count: mockDeployments.length, deployments: mockDeployments }),
          );

        const result = await client.diagnoseApplication(testAppUuid);

        expect(result.health.status).toBe('healthy');
        expect(result.health.issues.some((issue) => issue.includes('stale code'))).toBe(false);
      });

      it('should skip the deployment-freshness check without breaking diagnosis when deployments are unavailable', async () => {
        mockFetch
          .mockResolvedValueOnce(mockResponse(mockApp))
          .mockResolvedValueOnce(mockResponse(mockLogs))
          .mockResolvedValueOnce(mockResponse(mockEnvVars))
          .mockRejectedValueOnce(new Error('Deployments unavailable'));

        const result = await client.diagnoseApplication(testAppUuid);

        expect(result.application).not.toBeNull();
        expect(result.health.status).toBe('healthy');
        expect(result.recent_deployments).toEqual([]);
        expect(result.errors).toContain('deployments: Deployments unavailable');
        expect(result.health.issues.some((issue) => issue.includes('stale code'))).toBe(false);
      });

      it('should handle partial failures gracefully', async () => {
        mockFetch
          .mockResolvedValueOnce(mockResponse(mockApp))
          .mockRejectedValueOnce(new Error('Logs unavailable'))
          .mockResolvedValueOnce(mockResponse(mockEnvVars))
          .mockResolvedValueOnce(
            mockResponse({ count: mockDeployments.length, deployments: mockDeployments }),
          );

        const result = await client.diagnoseApplication(testAppUuid);

        expect(result.application).not.toBeNull();
        expect(result.logs).toBeNull();
        expect(result.errors).toContain('logs: Logs unavailable');
      });

      it('should handle complete failure gracefully', async () => {
        mockFetch
          .mockRejectedValueOnce(new Error('App not found'))
          .mockRejectedValueOnce(new Error('Logs unavailable'))
          .mockRejectedValueOnce(new Error('Env vars unavailable'))
          .mockRejectedValueOnce(new Error('Deployments unavailable'));

        const result = await client.diagnoseApplication(testAppUuid);

        expect(result.application).toBeNull();
        expect(result.logs).toBeNull();
        expect(result.health.status).toBe('unknown');
        expect(result.errors).toHaveLength(4);
      });

      it('should find application by name and diagnose it', async () => {
        const mockApps = [{ ...mockApp, uuid: 'found-uuid', name: 'my-app' }];
        mockFetch
          .mockResolvedValueOnce(mockResponse(mockApps)) // listApplications for lookup
          .mockResolvedValueOnce(mockResponse(mockApp))
          .mockResolvedValueOnce(mockResponse(mockLogs))
          .mockResolvedValueOnce(mockResponse(mockEnvVars))
          .mockResolvedValueOnce(mockResponse(mockDeployments));

        const result = await client.diagnoseApplication('my-app');

        expect(result.application).not.toBeNull();
        // First call should be to list apps for lookup
        expect(mockFetch).toHaveBeenNthCalledWith(
          1,
          'http://localhost:3000/api/v1/applications',
          expect.any(Object),
        );
      });

      it('should find application by domain and diagnose it', async () => {
        const mockApps = [{ ...mockApp, uuid: 'found-uuid', fqdn: 'https://shop.example.com' }];
        mockFetch
          .mockResolvedValueOnce(mockResponse(mockApps)) // listApplications for lookup
          .mockResolvedValueOnce(mockResponse(mockApp))
          .mockResolvedValueOnce(mockResponse(mockLogs))
          .mockResolvedValueOnce(mockResponse(mockEnvVars))
          .mockResolvedValueOnce(mockResponse(mockDeployments));

        const result = await client.diagnoseApplication('shop.example.com');

        expect(result.application).not.toBeNull();
      });

      it('should return error in result when application not found by name', async () => {
        mockFetch.mockResolvedValueOnce(mockResponse([])); // Empty app list

        const result = await client.diagnoseApplication('nonexistent-app');

        expect(result.application).toBeNull();
        expect(result.errors).toContain('No application found matching "nonexistent-app"');
      });
    });

    describe('diagnoseServer', () => {
      // Use UUID-like format that matches the isLikelyUuid check
      const testServerUuid = 'srv0uuid0test0001234567';
      const mockServer = {
        id: 1,
        uuid: testServerUuid,
        name: 'test-server',
        ip: '192.168.1.1',
        user: 'root',
        port: 22,
        status: 'running',
        is_reachable: true,
        is_usable: true,
        created_at: '2024-01-01',
        updated_at: '2024-01-01',
      };

      const mockResources = [
        {
          id: 1,
          uuid: 'res-1',
          name: 'app-1',
          type: 'application',
          status: 'running:healthy',
          created_at: '2024-01-01',
          updated_at: '2024-01-01',
        },
        {
          id: 2,
          uuid: 'res-2',
          name: 'db-1',
          type: 'database',
          status: 'running:healthy',
          created_at: '2024-01-01',
          updated_at: '2024-01-01',
        },
      ];

      const mockDomains = [{ ip: '192.168.1.1', domains: ['example.com', 'api.example.com'] }];

      const mockValidation = { message: 'Server is reachable and validated' };

      it('should aggregate all server data successfully', async () => {
        mockFetch
          .mockResolvedValueOnce(mockResponse(mockServer))
          .mockResolvedValueOnce(mockResponse(mockResources))
          .mockResolvedValueOnce(mockResponse(mockDomains))
          .mockResolvedValueOnce(mockResponse(mockValidation));

        const result = await client.diagnoseServer(testServerUuid);

        expect(result.server).toEqual({
          uuid: testServerUuid,
          name: 'test-server',
          ip: '192.168.1.1',
          status: 'running',
          is_reachable: true,
        });
        expect(result.health.status).toBe('healthy');
        expect(result.resources).toHaveLength(2);
        expect(result.domains).toHaveLength(1);
        expect(result.validation?.message).toBe('Server is reachable and validated');
        expect(result.errors).toBeUndefined();
      });

      it('should detect unreachable server', async () => {
        const unreachableServer = { ...mockServer, is_reachable: false };
        mockFetch
          .mockResolvedValueOnce(mockResponse(unreachableServer))
          .mockResolvedValueOnce(mockResponse(mockResources))
          .mockResolvedValueOnce(mockResponse(mockDomains))
          .mockResolvedValueOnce(mockResponse(mockValidation));

        const result = await client.diagnoseServer(testServerUuid);

        expect(result.health.status).toBe('unhealthy');
        expect(result.health.issues).toContain('Server is not reachable');
      });

      it('should detect unhealthy resources', async () => {
        const unhealthyResources = [
          { ...mockResources[0], status: 'exited:unhealthy' },
          { ...mockResources[1], status: 'running:healthy' },
        ];
        mockFetch
          .mockResolvedValueOnce(mockResponse(mockServer))
          .mockResolvedValueOnce(mockResponse(unhealthyResources))
          .mockResolvedValueOnce(mockResponse(mockDomains))
          .mockResolvedValueOnce(mockResponse(mockValidation));

        const result = await client.diagnoseServer(testServerUuid);

        expect(result.health.issues).toContain('1 unhealthy resource(s)');
      });

      it('should handle partial failures gracefully', async () => {
        mockFetch
          .mockResolvedValueOnce(mockResponse(mockServer))
          .mockRejectedValueOnce(new Error('Resources unavailable'))
          .mockResolvedValueOnce(mockResponse(mockDomains))
          .mockResolvedValueOnce(mockResponse(mockValidation));

        const result = await client.diagnoseServer(testServerUuid);

        expect(result.server).not.toBeNull();
        expect(result.resources).toEqual([]);
        expect(result.errors).toContain('resources: Resources unavailable');
      });

      it('should find server by name and diagnose it', async () => {
        const mockServers = [{ ...mockServer, uuid: 'found-uuid', name: 'coolify-apps' }];
        mockFetch
          .mockResolvedValueOnce(mockResponse(mockServers)) // listServers for lookup
          .mockResolvedValueOnce(mockResponse(mockServer))
          .mockResolvedValueOnce(mockResponse(mockResources))
          .mockResolvedValueOnce(mockResponse(mockDomains))
          .mockResolvedValueOnce(mockResponse(mockValidation));

        const result = await client.diagnoseServer('coolify-apps');

        expect(result.server).not.toBeNull();
        // First call should be to list servers for lookup
        expect(mockFetch).toHaveBeenNthCalledWith(
          1,
          'http://localhost:3000/api/v1/servers',
          expect.any(Object),
        );
      });

      it('should find server by IP and diagnose it', async () => {
        const mockServers = [{ ...mockServer, uuid: 'found-uuid', ip: '10.0.0.5' }];
        mockFetch
          .mockResolvedValueOnce(mockResponse(mockServers)) // listServers for lookup
          .mockResolvedValueOnce(mockResponse(mockServer))
          .mockResolvedValueOnce(mockResponse(mockResources))
          .mockResolvedValueOnce(mockResponse(mockDomains))
          .mockResolvedValueOnce(mockResponse(mockValidation));

        const result = await client.diagnoseServer('10.0.0.5');

        expect(result.server).not.toBeNull();
      });

      it('should return error in result when server not found by name', async () => {
        mockFetch.mockResolvedValueOnce(mockResponse([])); // Empty server list

        const result = await client.diagnoseServer('nonexistent-server');

        expect(result.server).toBeNull();
        expect(result.errors).toContain('No server found matching "nonexistent-server"');
      });
    });

    describe('findInfrastructureIssues', () => {
      const mockServers = [
        {
          id: 1,
          uuid: 'server-1',
          name: 'healthy-server',
          ip: '1.1.1.1',
          user: 'root',
          port: 22,
          is_reachable: true,
          created_at: '2024-01-01',
          updated_at: '2024-01-01',
        },
        {
          id: 2,
          uuid: 'server-2',
          name: 'unreachable-server',
          ip: '2.2.2.2',
          user: 'root',
          port: 22,
          is_reachable: false,
          status: 'error',
          created_at: '2024-01-01',
          updated_at: '2024-01-01',
        },
      ];

      const mockApplications = [
        {
          id: 1,
          uuid: 'app-1',
          name: 'healthy-app',
          status: 'running:healthy',
          created_at: '2024-01-01',
          updated_at: '2024-01-01',
        },
        {
          id: 2,
          uuid: 'app-2',
          name: 'unhealthy-app',
          status: 'exited:unhealthy',
          created_at: '2024-01-01',
          updated_at: '2024-01-01',
        },
      ];

      const mockDatabases = [
        {
          id: 1,
          uuid: 'db-1',
          name: 'healthy-db',
          type: 'postgresql',
          status: 'running:healthy',
          is_public: false,
          image: 'postgres:16',
          created_at: '2024-01-01',
          updated_at: '2024-01-01',
        },
        {
          id: 2,
          uuid: 'db-2',
          name: 'stopped-db',
          type: 'redis',
          status: 'exited:unhealthy',
          is_public: false,
          image: 'redis:7',
          created_at: '2024-01-01',
          updated_at: '2024-01-01',
        },
      ];

      const mockServices = [
        {
          id: 1,
          uuid: 'svc-1',
          name: 'healthy-service',
          type: 'pocketbase',
          status: 'running:healthy',
          created_at: '2024-01-01',
          updated_at: '2024-01-01',
        },
        {
          id: 2,
          uuid: 'svc-2',
          name: 'exited-service',
          type: 'n8n',
          status: 'exited',
          created_at: '2024-01-01',
          updated_at: '2024-01-01',
        },
      ];

      it('should find all infrastructure issues', async () => {
        mockFetch
          .mockResolvedValueOnce(mockResponse(mockServers))
          .mockResolvedValueOnce(mockResponse(mockApplications))
          .mockResolvedValueOnce(mockResponse(mockDatabases))
          .mockResolvedValueOnce(mockResponse([])) // /resources — listDatabases collision merge (#336)
          .mockResolvedValueOnce(mockResponse(mockServices))
          .mockResolvedValueOnce(mockResponse(mockServers[0])) // GET /servers/server-1 (proxy check)
          .mockResolvedValueOnce(mockResponse(mockServers[1])); // GET /servers/server-2

        const result = await client.findInfrastructureIssues();

        expect(result.summary.total_issues).toBe(4);
        expect(result.summary.unreachable_servers).toBe(1);
        expect(result.summary.unhealthy_applications).toBe(1);
        expect(result.summary.unhealthy_databases).toBe(1);
        expect(result.summary.unhealthy_services).toBe(1);
        expect(result.summary.warnings).toBe(0);
        expect(result.issues).toHaveLength(4);
        expect(result.issues.every((i) => i.severity === 'critical')).toBe(true);
        expect(result.errors).toBeUndefined();
      });

      it('should return empty issues when everything is healthy', async () => {
        const healthyServers = [mockServers[0]];
        const healthyApps = [mockApplications[0]];
        const healthyDbs = [mockDatabases[0]];
        const healthySvcs = [mockServices[0]];

        mockFetch
          .mockResolvedValueOnce(mockResponse(healthyServers))
          .mockResolvedValueOnce(mockResponse(healthyApps))
          .mockResolvedValueOnce(mockResponse(healthyDbs))
          .mockResolvedValueOnce(mockResponse([])) // /resources
          .mockResolvedValueOnce(mockResponse(healthySvcs))
          .mockResolvedValueOnce(mockResponse(mockServers[0])); // GET /servers/server-1

        const result = await client.findInfrastructureIssues();

        expect(result.summary.total_issues).toBe(0);
        expect(result.summary.warnings).toBe(0);
        expect(result.issues).toHaveLength(0);
      });

      it('should surface running:unknown health and available proxy updates as warnings', async () => {
        // The field test that raised #336: an app in running:unknown and a
        // server with an available Traefik patch produced zero findings.
        const unknownApp = {
          id: 3,
          uuid: 'app-3',
          name: 'no-healthcheck-app',
          status: 'running:unknown',
          created_at: '2024-01-01',
          updated_at: '2024-01-01',
        };
        const unknownSvc = {
          id: 3,
          uuid: 'svc-3',
          name: 'no-healthcheck-service',
          type: 'n8n',
          status: 'running:unknown',
          created_at: '2024-01-01',
          updated_at: '2024-01-01',
        };
        const outdatedProxyServer = {
          ...mockServers[0],
          // Shape verified live against Coolify v4.3.7 (GET /servers/{uuid}).
          traefik_outdated_info: {
            current: '3.6.8',
            latest: '3.6.23',
            type: 'patch_update',
            checked_at: '2026-08-16T00:00:55+00:00',
          },
        };
        mockFetch
          .mockResolvedValueOnce(mockResponse([mockServers[0]]))
          .mockResolvedValueOnce(mockResponse([unknownApp]))
          .mockResolvedValueOnce(mockResponse([mockDatabases[0]]))
          .mockResolvedValueOnce(mockResponse([])) // /resources
          .mockResolvedValueOnce(mockResponse([unknownSvc]))
          .mockResolvedValueOnce(mockResponse(outdatedProxyServer)); // GET /servers/server-1

        const result = await client.findInfrastructureIssues();

        expect(result.summary.total_issues).toBe(3);
        expect(result.summary.warnings).toBe(3);
        // Warnings must not inflate the critical counts.
        expect(result.summary.unhealthy_applications).toBe(0);
        expect(result.summary.unhealthy_services).toBe(0);
        expect(result.summary.unreachable_servers).toBe(0);
        expect(result.issues.every((i) => i.severity === 'warning')).toBe(true);
        const proxyIssue = result.issues.find((i) => i.type === 'server');
        expect(proxyIssue?.issue).toBe('Proxy (Traefik) patch update available: 3.6.8 → 3.6.23');
        expect(result.issues.find((i) => i.type === 'application')?.issue).toContain(
          'running but health unknown',
        );
      });

      it('should warn on databases with unknown health and non-patch proxy updates', async () => {
        const unknownDb = {
          ...mockDatabases[0],
          uuid: 'db-3',
          name: 'no-healthcheck-db',
          status: 'running:unknown',
        };
        const statusServer = { ...mockServers[0], status: 'running' };
        const minorOutdatedServer = {
          ...statusServer,
          traefik_outdated_info: { current: '3.6.8', latest: '3.7.8', type: 'minor_update' },
        };
        mockFetch
          .mockResolvedValueOnce(mockResponse([statusServer]))
          .mockResolvedValueOnce(mockResponse([mockApplications[0]]))
          .mockResolvedValueOnce(mockResponse([unknownDb]))
          .mockResolvedValueOnce(mockResponse([])) // /resources
          .mockResolvedValueOnce(mockResponse([mockServices[0]]))
          .mockResolvedValueOnce(mockResponse(minorOutdatedServer)); // GET /servers/server-1

        const result = await client.findInfrastructureIssues();

        expect(result.summary.warnings).toBe(2);
        expect(result.summary.unhealthy_databases).toBe(0);
        expect(result.issues.find((i) => i.type === 'database')?.issue).toContain(
          'running but health unknown',
        );
        const proxyIssue = result.issues.find((i) => i.type === 'server');
        expect(proxyIssue?.issue).toBe('Proxy (Traefik) update available: 3.6.8 → 3.7.8');
        expect(proxyIssue?.status).toBe('running');
      });

      it('should handle partial failures and still report issues', async () => {
        mockFetch
          .mockResolvedValueOnce(mockResponse(mockServers))
          .mockRejectedValueOnce(new Error('Applications unavailable'))
          .mockResolvedValueOnce(mockResponse(mockDatabases))
          .mockResolvedValueOnce(mockResponse([])) // /resources
          .mockResolvedValueOnce(mockResponse(mockServices))
          .mockResolvedValueOnce(mockResponse(mockServers[0])) // GET /servers/server-1
          .mockResolvedValueOnce(mockResponse(mockServers[1])); // GET /servers/server-2

        const result = await client.findInfrastructureIssues();

        expect(result.summary.unreachable_servers).toBe(1);
        expect(result.summary.unhealthy_databases).toBe(1);
        expect(result.summary.unhealthy_services).toBe(1);
        expect(result.summary.unhealthy_applications).toBe(0); // Failed to fetch
        expect(result.errors).toContain('applications: Applications unavailable');
      });

      it('should keep scanning when a per-server detail fetch fails', async () => {
        mockFetch
          .mockResolvedValueOnce(mockResponse([mockServers[0]]))
          .mockResolvedValueOnce(mockResponse([mockApplications[0]]))
          .mockResolvedValueOnce(mockResponse([mockDatabases[0]]))
          .mockResolvedValueOnce(mockResponse([])) // /resources
          .mockResolvedValueOnce(mockResponse([mockServices[0]]))
          .mockRejectedValueOnce(new Error('server details unavailable')); // GET /servers/server-1

        const result = await client.findInfrastructureIssues();

        expect(result.summary.total_issues).toBe(0);
        expect(result.errors).toContain('server healthy-server: server details unavailable');
      });
    });
  });

  // ===========================================================================
  // Batch Operations Tests
  // ===========================================================================
  describe('Batch Operations', () => {
    // Applications are matched to a project by `environment_id`, not by a
    // `project_uuid` field — `GET /applications` does not return one. These
    // fixtures previously set `project_uuid`, which made the tests pass against
    // a response shape Coolify has never sent while the real filter matched
    // nothing. Verified live against 4.1.2. See `applicationsInProject`.
    const mockProject = {
      id: 1,
      uuid: 'proj-1',
      name: 'project-one',
      environments: [
        { id: 10, uuid: 'env-10', name: 'production', created_at: 'x', updated_at: 'x' },
        { id: 11, uuid: 'env-11', name: 'staging', created_at: 'x', updated_at: 'x' },
      ],
    };

    const mockProjectApps = [
      {
        id: 1,
        uuid: 'app-1',
        name: 'app-one',
        environment_id: 10,
        status: 'running',
        created_at: '2024-01-01',
        updated_at: '2024-01-01',
      },
      {
        id: 2,
        uuid: 'app-2',
        name: 'app-two',
        environment_id: 11,
        status: 'running',
        created_at: '2024-01-01',
        updated_at: '2024-01-01',
      },
      {
        id: 3,
        uuid: 'app-3',
        name: 'app-three',
        environment_id: 99, // Environment belonging to a different project
        status: 'running',
        created_at: '2024-01-01',
        updated_at: '2024-01-01',
      },
    ];

    describe('projectContents', () => {
      // Databases and services resolve by `environment_id` exactly as
      // applications do — verified live against 4.1.2, neither list endpoint
      // returns `project_uuid`.
      const mockProjectDbs = [
        { id: 1, uuid: 'db-1', name: 'orders-pg', environment_id: 10 },
        { id: 2, uuid: 'db-2', name: 'elsewhere-pg', environment_id: 99 },
      ];
      const mockProjectSvcs = [
        { id: 1, uuid: 'svc-1', name: 'umami', environment_id: 11 },
        { id: 2, uuid: 'svc-2', name: 'elsewhere-svc', environment_id: 99 },
      ];

      const stubAll = (project: unknown = mockProject): void => {
        mockFetch
          .mockResolvedValueOnce(mockResponse(project))
          .mockResolvedValueOnce(mockResponse(mockProjectApps))
          .mockResolvedValueOnce(mockResponse(mockProjectDbs))
          .mockResolvedValueOnce(mockResponse([])) // /resources — listDatabases collision merge (#336)
          .mockResolvedValueOnce(mockResponse(mockProjectSvcs));
      };

      it('resolves applications, databases and services by environment', async () => {
        stubAll();

        const result = await client.projectContents('proj-1');

        expect(result.project.uuid).toBe('proj-1');
        expect(result.applications.map((a) => a.uuid)).toEqual(['app-1', 'app-2']);
        expect(result.databases.map((d) => d.uuid)).toEqual(['db-1']);
        expect(result.services.map((s) => s.uuid)).toEqual(['svc-1']);
      });

      it('excludes resources in another project’s environments', async () => {
        stubAll();

        const result = await client.projectContents('proj-1');

        // env 99 belongs elsewhere; a delete prompt naming it would overstate.
        expect(result.databases.map((d) => d.uuid)).not.toContain('db-2');
        expect(result.services.map((s) => s.uuid)).not.toContain('svc-2');
      });

      it('returns empty lists for a genuinely empty project', async () => {
        stubAll({ ...mockProject, environments: [] });

        const result = await client.projectContents('proj-1');

        expect(result.applications).toEqual([]);
        expect(result.databases).toEqual([]);
        expect(result.services).toEqual([]);
      });

      it('throws rather than reporting an unresolvable project as empty', async () => {
        // "Could not find out" is not "nothing to delete". Reporting the second
        // for the first is how a delete confirmation understates itself.
        stubAll({ ...mockProject, environments: undefined });

        await expect(client.projectContents('proj-1')).rejects.toThrow(
          /Could not resolve environments/,
        );
      });
    });

    describe('restartProjectApps', () => {
      it('should restart all apps in a project', async () => {
        mockFetch
          .mockResolvedValueOnce(mockResponse(mockProject))
          .mockResolvedValueOnce(mockResponse(mockProjectApps))
          .mockResolvedValueOnce(mockResponse({ message: 'Restarted' })) // app-1
          .mockResolvedValueOnce(mockResponse({ message: 'Restarted' })); // app-2

        const result = await client.restartProjectApps('proj-1');

        expect(result.summary.total).toBe(2);
        expect(result.summary.succeeded).toBe(2);
        expect(result.summary.failed).toBe(0);
        expect(result.succeeded).toEqual([
          { uuid: 'app-1', name: 'app-one' },
          { uuid: 'app-2', name: 'app-two' },
        ]);
        expect(result.failed).toEqual([]);
      });

      it('should handle partial failures gracefully', async () => {
        mockFetch
          .mockResolvedValueOnce(mockResponse(mockProject))
          .mockResolvedValueOnce(mockResponse(mockProjectApps))
          .mockResolvedValueOnce(mockResponse({ message: 'Restarted' }))
          .mockRejectedValueOnce(new Error('App not running'));

        const result = await client.restartProjectApps('proj-1');

        expect(result.summary.succeeded).toBe(1);
        expect(result.summary.failed).toBe(1);
        expect(result.succeeded).toHaveLength(1);
        expect(result.failed).toHaveLength(1);
        expect(result.failed[0].error).toBe('App not running');
      });

      it('should return empty result for empty project', async () => {
        mockFetch
          .mockResolvedValueOnce(mockResponse({ ...mockProject, environments: [] }))
          .mockResolvedValueOnce(mockResponse([]));

        const result = await client.restartProjectApps('empty-project');

        expect(result.summary.total).toBe(0);
        expect(result.summary.succeeded).toBe(0);
        expect(result.summary.failed).toBe(0);
      });

      it('should return empty result for a project whose environments hold no apps', async () => {
        mockFetch
          .mockResolvedValueOnce(mockResponse({ ...mockProject, environments: [{ id: 77 }] }))
          .mockResolvedValueOnce(mockResponse(mockProjectApps));

        const result = await client.restartProjectApps('nonexistent-project');

        expect(result.summary.total).toBe(0);
      });

      it('should skip the lookup entirely when apps are supplied', async () => {
        // The #261 path: the confirmation prompt already listed and filtered, so
        // the operation acts on exactly the set the human approved rather than
        // re-resolving it.
        mockFetch.mockResolvedValueOnce(mockResponse({ message: 'Restarted' }));

        const result = await client.restartProjectApps('proj-1', [mockProjectApps[0]] as never);

        expect(result.summary.total).toBe(1);
        expect(mockFetch).toHaveBeenCalledTimes(1);
      });

      it('should treat an explicitly empty approved set as "restart nothing"', async () => {
        // `??=` preserves an empty array rather than re-resolving it. Easy to
        // break with a `|| await …` in a later refactor, at which point an
        // approved-nothing turns into a restart-everything.
        const result = await client.restartProjectApps('proj-1', []);

        expect(result.summary.total).toBe(0);
        expect(mockFetch).not.toHaveBeenCalled();
      });

      it('should throw rather than report zero when environments cannot be resolved', async () => {
        // An absent `environments` array means the project could not be
        // resolved. Defaulting it to `[]` would match nothing and report a
        // cheerful "0 succeeded" — exactly the silent no-op this resolution
        // path exists to fix, reintroduced from a different direction.
        mockFetch
          .mockResolvedValueOnce(mockResponse({ id: 1, uuid: 'proj-1', name: 'p' }))
          .mockResolvedValueOnce(mockResponse(mockProjectApps));

        await expect(client.restartProjectApps('proj-1')).rejects.toThrow(
          /Could not resolve environments/,
        );
      });
    });

    describe('bulkEnvUpdate', () => {
      const mockApps = [
        {
          id: 1,
          uuid: 'app-1',
          name: 'app-one',
          status: 'running',
          created_at: '2024-01-01',
          updated_at: '2024-01-01',
        },
        {
          id: 2,
          uuid: 'app-2',
          name: 'app-two',
          status: 'running',
          created_at: '2024-01-01',
          updated_at: '2024-01-01',
        },
        {
          id: 3,
          uuid: 'app-3',
          name: 'app-three',
          status: 'running',
          created_at: '2024-01-01',
          updated_at: '2024-01-01',
        },
      ];

      it('should update env var across multiple apps', async () => {
        mockFetch
          .mockResolvedValueOnce(mockResponse(mockApps)) // listApplications
          .mockResolvedValueOnce(mockResponse({ message: 'Updated' })) // app-1
          .mockResolvedValueOnce(mockResponse({ message: 'Updated' })); // app-2

        const result = await client.bulkEnvUpdate(['app-1', 'app-2'], 'API_KEY', 'new-value');

        expect(result.summary.total).toBe(2);
        expect(result.summary.succeeded).toBe(2);
        expect(result.summary.failed).toBe(0);
        expect(result.succeeded).toEqual([
          { uuid: 'app-1', name: 'app-one' },
          { uuid: 'app-2', name: 'app-two' },
        ]);
      });

      it('should handle partial failures', async () => {
        mockFetch
          .mockResolvedValueOnce(mockResponse(mockApps))
          .mockResolvedValueOnce(mockResponse({ message: 'Updated' }))
          .mockRejectedValueOnce(new Error('App not found'));

        const result = await client.bulkEnvUpdate(['app-1', 'app-2'], 'API_KEY', 'new-value');

        expect(result.summary.succeeded).toBe(1);
        expect(result.summary.failed).toBe(1);
        expect(result.failed[0].error).toBe('App not found');
      });

      it('should handle unknown app UUIDs gracefully', async () => {
        mockFetch
          .mockResolvedValueOnce(mockResponse(mockApps))
          .mockResolvedValueOnce(mockResponse({ message: 'Updated' }))
          .mockRejectedValueOnce(new Error('Application not found'));

        const result = await client.bulkEnvUpdate(['app-1', 'unknown-app'], 'API_KEY', 'new-value');

        expect(result.summary.total).toBe(2);
        expect(result.summary.succeeded).toBe(1);
        expect(result.summary.failed).toBe(1);
        expect(result.succeeded[0].uuid).toBe('app-1');
        expect(result.failed[0].uuid).toBe('unknown-app');
        expect(result.failed[0].error).toBe('Application not found');
      });

      it('should return empty result for empty app UUIDs array', async () => {
        const result = await client.bulkEnvUpdate([], 'API_KEY', 'new-value');

        expect(result.summary.total).toBe(0);
        expect(result.summary.succeeded).toBe(0);
        expect(result.summary.failed).toBe(0);
        // No API calls should be made
        expect(mockFetch).not.toHaveBeenCalled();
      });

      it('should send buildtime flag when specified', async () => {
        mockFetch
          .mockResolvedValueOnce(mockResponse(mockApps))
          .mockResolvedValueOnce(mockResponse({ message: 'Updated' }));

        await client.bulkEnvUpdate(['app-1'], 'BUILD_VAR', 'value', true);

        // Verify the PATCH call was made with is_buildtime (one word — Coolify API field name)
        expect(mockFetch).toHaveBeenCalledWith(
          'http://localhost:3000/api/v1/applications/app-1/envs',
          expect.objectContaining({
            method: 'PATCH',
            body: JSON.stringify({ key: 'BUILD_VAR', value: 'value', is_buildtime: true }),
          }),
        );
      });

      it('should send both buildtime and runtime flags for runtime-only vars', async () => {
        mockFetch
          .mockResolvedValueOnce(mockResponse(mockApps))
          .mockResolvedValueOnce(mockResponse({ message: 'Updated' }));

        await client.bulkEnvUpdate(['app-1'], 'PEM_KEY', 'multiline-value', false, true);

        expect(mockFetch).toHaveBeenCalledWith(
          'http://localhost:3000/api/v1/applications/app-1/envs',
          expect.objectContaining({
            method: 'PATCH',
            body: JSON.stringify({
              key: 'PEM_KEY',
              value: 'multiline-value',
              is_buildtime: false,
              is_runtime: true,
            }),
          }),
        );
      });

      it('should send only is_runtime when buildtime is left undefined', async () => {
        mockFetch
          .mockResolvedValueOnce(mockResponse(mockApps))
          .mockResolvedValueOnce(mockResponse({ message: 'Updated' }));

        await client.bulkEnvUpdate(['app-1'], 'API_KEY', 'val', undefined, false);

        expect(mockFetch).toHaveBeenCalledWith(
          'http://localhost:3000/api/v1/applications/app-1/envs',
          expect.objectContaining({
            method: 'PATCH',
            body: JSON.stringify({ key: 'API_KEY', value: 'val', is_runtime: false }),
          }),
        );
      });
    });

    describe('stopAllApps', () => {
      const mockApps = [
        {
          id: 1,
          uuid: 'app-1',
          name: 'running-app',
          status: 'running:healthy',
          created_at: '2024-01-01',
          updated_at: '2024-01-01',
        },
        {
          id: 2,
          uuid: 'app-2',
          name: 'healthy-app',
          status: 'healthy',
          created_at: '2024-01-01',
          updated_at: '2024-01-01',
        },
        {
          id: 3,
          uuid: 'app-3',
          name: 'stopped-app',
          status: 'exited',
          created_at: '2024-01-01',
          updated_at: '2024-01-01',
        },
      ];

      it('should stop all running apps', async () => {
        mockFetch
          .mockResolvedValueOnce(mockResponse(mockApps))
          .mockResolvedValueOnce(mockResponse({ message: 'Stopped' })) // app-1
          .mockResolvedValueOnce(mockResponse({ message: 'Stopped' })); // app-2

        const result = await client.stopAllApps();

        // Only 2 apps are running (app-1 and app-2), app-3 is already stopped
        expect(result.summary.total).toBe(2);
        expect(result.summary.succeeded).toBe(2);
        expect(result.summary.failed).toBe(0);
      });

      it('should handle partial failures', async () => {
        mockFetch
          .mockResolvedValueOnce(mockResponse(mockApps))
          .mockResolvedValueOnce(mockResponse({ message: 'Stopped' }))
          .mockRejectedValueOnce(new Error('Failed to stop'));

        const result = await client.stopAllApps();

        expect(result.summary.succeeded).toBe(1);
        expect(result.summary.failed).toBe(1);
      });

      it('should return empty result when no running apps', async () => {
        const stoppedApps = [
          { ...mockApps[2] }, // Only the stopped app
        ];
        mockFetch.mockResolvedValueOnce(mockResponse(stoppedApps));

        const result = await client.stopAllApps();

        expect(result.summary.total).toBe(0);
      });
    });

    describe('redeployProjectApps', () => {
      it('should redeploy all apps in a project', async () => {
        mockFetch
          .mockResolvedValueOnce(mockResponse(mockProject))
          .mockResolvedValueOnce(mockResponse(mockProjectApps))
          .mockResolvedValueOnce(mockResponse({ message: 'Deployed' })) // app-1
          .mockResolvedValueOnce(mockResponse({ message: 'Deployed' })); // app-2

        const result = await client.redeployProjectApps('proj-1');

        expect(result.summary.total).toBe(2);
        expect(result.summary.succeeded).toBe(2);
        expect(result.summary.failed).toBe(0);
      });

      it('should use force=true by default', async () => {
        mockFetch
          .mockResolvedValueOnce(mockResponse(mockProject))
          .mockResolvedValueOnce(mockResponse(mockProjectApps))
          .mockResolvedValueOnce(mockResponse({ message: 'Deployed' }))
          .mockResolvedValueOnce(mockResponse({ message: 'Deployed' }));

        await client.redeployProjectApps('proj-1');

        // Verify deploy calls use force=true
        expect(mockFetch).toHaveBeenCalledWith(
          'http://localhost:3000/api/v1/deploy?tag=app-1&force=true',
          expect.any(Object),
        );
      });

      it('should support force=false', async () => {
        mockFetch
          .mockResolvedValueOnce(mockResponse(mockProject))
          .mockResolvedValueOnce(mockResponse(mockProjectApps))
          .mockResolvedValueOnce(mockResponse({ message: 'Deployed' }))
          .mockResolvedValueOnce(mockResponse({ message: 'Deployed' }));

        await client.redeployProjectApps('proj-1', false);

        expect(mockFetch).toHaveBeenCalledWith(
          'http://localhost:3000/api/v1/deploy?tag=app-1&force=false',
          expect.any(Object),
        );
      });

      it('should handle partial failures', async () => {
        mockFetch
          .mockResolvedValueOnce(mockResponse(mockProject))
          .mockResolvedValueOnce(mockResponse(mockProjectApps))
          .mockResolvedValueOnce(mockResponse({ message: 'Deployed' }))
          .mockRejectedValueOnce(new Error('Build failed'));

        const result = await client.redeployProjectApps('proj-1');

        expect(result.summary.succeeded).toBe(1);
        expect(result.summary.failed).toBe(1);
        expect(result.failed[0].error).toBe('Build failed');
      });

      it('should return empty result for empty project', async () => {
        mockFetch
          .mockResolvedValueOnce(mockResponse({ ...mockProject, environments: [] }))
          .mockResolvedValueOnce(mockResponse([]));

        const result = await client.redeployProjectApps('empty-project');

        expect(result.summary.total).toBe(0);
      });

      it('should skip the lookup entirely when apps are supplied', async () => {
        mockFetch.mockResolvedValueOnce(mockResponse({ message: 'Deployed' }));

        const result = await client.redeployProjectApps('proj-1', true, [
          mockProjectApps[0],
        ] as never);

        expect(result.summary.total).toBe(1);
        expect(mockFetch).toHaveBeenCalledTimes(1);
      });
    });
  });

  // ===========================================================================
  // Application Storage endpoints
  // ===========================================================================

  describe('listApplicationStorages', () => {
    it('should list application storages', async () => {
      const mockData = { persistent_storages: [], file_storages: [] };
      mockFetch.mockResolvedValueOnce(mockResponse(mockData));
      const result = await client.listApplicationStorages('app-uuid');
      expect(result).toEqual(mockData);
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/applications/app-uuid/storages',
        expect.any(Object),
      );
    });
  });

  describe('createApplicationStorage', () => {
    it('should create application storage', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ message: 'Storage created.' }));
      const result = await client.createApplicationStorage('app-uuid', {
        type: 'persistent',
        mount_path: '/data',
        name: 'my-vol',
      });
      expect(result).toEqual({ message: 'Storage created.' });
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/applications/app-uuid/storages',
        expect.objectContaining({ method: 'POST' }),
      );
    });
  });

  describe('updateApplicationStorage', () => {
    it('should update application storage', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ message: 'Storage updated.' }));
      const result = await client.updateApplicationStorage('app-uuid', {
        uuid: 'stor-uuid',
        type: 'persistent',
        name: 'renamed',
      });
      expect(result).toEqual({ message: 'Storage updated.' });
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/applications/app-uuid/storages',
        expect.objectContaining({ method: 'PATCH' }),
      );
    });
  });

  describe('deleteApplicationStorage', () => {
    it('should delete application storage', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ message: 'Storage deleted.' }));
      const result = await client.deleteApplicationStorage('app-uuid', 'stor-uuid');
      expect(result).toEqual({ message: 'Storage deleted.' });
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/applications/app-uuid/storages/stor-uuid',
        expect.objectContaining({ method: 'DELETE' }),
      );
    });
  });

  // ===========================================================================
  // Application Scheduled Task endpoints
  // ===========================================================================

  describe('listApplicationScheduledTasks', () => {
    it('should list scheduled tasks', async () => {
      const mockTasks = [
        {
          id: 1,
          uuid: 'task-1',
          name: 'backup',
          command: 'pg_dump',
          frequency: '0 * * * *',
          enabled: true,
          timeout: 300,
          created_at: '2024-01-01',
          updated_at: '2024-01-01',
        },
      ];
      mockFetch.mockResolvedValueOnce(mockResponse(mockTasks));
      const result = await client.listApplicationScheduledTasks('app-uuid');
      expect(result).toEqual(mockTasks);
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/applications/app-uuid/scheduled-tasks',
        expect.any(Object),
      );
    });
  });

  describe('createApplicationScheduledTask', () => {
    it('should create a scheduled task', async () => {
      const mockTask = {
        id: 1,
        uuid: 'task-1',
        name: 'backup',
        command: 'pg_dump',
        frequency: '0 * * * *',
        enabled: true,
        timeout: 300,
        created_at: '2024-01-01',
        updated_at: '2024-01-01',
      };
      mockFetch.mockResolvedValueOnce(mockResponse(mockTask));
      const result = await client.createApplicationScheduledTask('app-uuid', {
        name: 'backup',
        command: 'pg_dump',
        frequency: '0 * * * *',
      });
      expect(result).toEqual(mockTask);
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/applications/app-uuid/scheduled-tasks',
        expect.objectContaining({ method: 'POST' }),
      );
    });
  });

  describe('updateApplicationScheduledTask', () => {
    it('should update a scheduled task', async () => {
      const mockTask = {
        id: 1,
        uuid: 'task-1',
        name: 'backup-v2',
        command: 'pg_dump -Fc',
        frequency: '0 * * * *',
        enabled: true,
        timeout: 300,
        created_at: '2024-01-01',
        updated_at: '2024-01-01',
      };
      mockFetch.mockResolvedValueOnce(mockResponse(mockTask));
      const result = await client.updateApplicationScheduledTask('app-uuid', 'task-1', {
        name: 'backup-v2',
      });
      expect(result).toEqual(mockTask);
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/applications/app-uuid/scheduled-tasks/task-1',
        expect.objectContaining({ method: 'PATCH' }),
      );
    });
  });

  describe('deleteApplicationScheduledTask', () => {
    it('should delete a scheduled task', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ message: 'Scheduled task deleted.' }));
      const result = await client.deleteApplicationScheduledTask('app-uuid', 'task-1');
      expect(result).toEqual({ message: 'Scheduled task deleted.' });
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/applications/app-uuid/scheduled-tasks/task-1',
        expect.objectContaining({ method: 'DELETE' }),
      );
    });
  });

  describe('listApplicationScheduledTaskExecutions', () => {
    it('should list task executions', async () => {
      const mockExecs = [
        {
          uuid: 'exec-1',
          status: 'success',
          retry_count: 0,
          created_at: '2024-01-01',
          updated_at: '2024-01-01',
        },
      ];
      mockFetch.mockResolvedValueOnce(mockResponse(mockExecs));
      const result = await client.listApplicationScheduledTaskExecutions('app-uuid', 'task-1');
      expect(result).toEqual(mockExecs);
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/applications/app-uuid/scheduled-tasks/task-1/executions',
        expect.any(Object),
      );
    });
  });

  // ===========================================================================
  // Application Preview endpoint
  // ===========================================================================

  describe('deleteApplicationPreview', () => {
    it('should delete a preview deployment', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ message: 'Preview deleted.' }));
      const result = await client.deleteApplicationPreview('app-uuid', 42);
      expect(result).toEqual({ message: 'Preview deleted.' });
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/applications/app-uuid/previews/42',
        expect.objectContaining({ method: 'DELETE' }),
      );
    });
  });

  // ===========================================================================
  // Database Environment Variable endpoints
  // ===========================================================================

  describe('listDatabaseEnvVars', () => {
    const mockEnvs = [
      {
        id: 1,
        uuid: 'env-1',
        key: 'DB_PASSWORD',
        value: 'super-secret',
        real_value: 'super-secret',
        is_buildtime: false,
        is_literal: false,
        is_multiline: false,
        is_preview: false,
        is_shared: false,
        is_shown_once: false,
        created_at: '2024-01-01',
        updated_at: '2024-01-01',
      },
    ];

    it('should list database env vars with values masked by default (#276)', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse(mockEnvs));
      const result = await client.listDatabaseEnvVars('db-uuid');
      // value and real_value masked, metadata preserved
      expect(result[0].value).toBe('***');
      expect(result[0].real_value).toBe('***');
      expect(result[0]).toMatchObject({ uuid: 'env-1', key: 'DB_PASSWORD' });
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/databases/db-uuid/envs',
        expect.any(Object),
      );
    });

    it('should list database env vars with real values when reveal=true (#276)', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse(mockEnvs));
      const result = await client.listDatabaseEnvVars('db-uuid', { reveal: true });
      expect(result).toEqual(mockEnvs);
    });

    it('should mask database env vars when reveal=false (#276)', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse(mockEnvs));
      const result = await client.listDatabaseEnvVars('db-uuid', { reveal: false });
      expect(result[0].value).toBe('***');
      expect(result[0].real_value).toBe('***');
    });
  });

  describe('createDatabaseEnvVar', () => {
    it('should create a database env var', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ uuid: 'env-1' }));
      const result = await client.createDatabaseEnvVar('db-uuid', {
        key: 'DB_HOST',
        value: 'localhost',
      });
      expect(result).toEqual({ uuid: 'env-1' });
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/databases/db-uuid/envs',
        expect.objectContaining({ method: 'POST' }),
      );
    });
  });

  describe('updateDatabaseEnvVar', () => {
    it('should update a database env var', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ message: 'Updated.' }));
      const result = await client.updateDatabaseEnvVar('db-uuid', {
        key: 'DB_HOST',
        value: '127.0.0.1',
      });
      expect(result).toEqual({ message: 'Updated.' });
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/databases/db-uuid/envs',
        expect.objectContaining({ method: 'PATCH' }),
      );
    });
  });

  describe('bulkUpdateDatabaseEnvVars', () => {
    it('should bulk update database env vars', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ message: 'Bulk updated.' }));
      const result = await client.bulkUpdateDatabaseEnvVars('db-uuid', {
        data: [{ key: 'A', value: '1' }],
      });
      expect(result).toEqual({ message: 'Bulk updated.' });
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/databases/db-uuid/envs/bulk',
        expect.objectContaining({ method: 'PATCH' }),
      );
    });
  });

  describe('deleteDatabaseEnvVar', () => {
    it('should delete a database env var', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ message: 'Deleted.' }));
      const result = await client.deleteDatabaseEnvVar('db-uuid', 'env-uuid');
      expect(result).toEqual({ message: 'Deleted.' });
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/databases/db-uuid/envs/env-uuid',
        expect.objectContaining({ method: 'DELETE' }),
      );
    });
  });

  // ===========================================================================
  // Database Storage endpoints
  // ===========================================================================

  describe('listDatabaseStorages', () => {
    it('should list database storages', async () => {
      const mockData = { persistent_storages: [], file_storages: [] };
      mockFetch.mockResolvedValueOnce(mockResponse(mockData));
      const result = await client.listDatabaseStorages('db-uuid');
      expect(result).toEqual(mockData);
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/databases/db-uuid/storages',
        expect.any(Object),
      );
    });
  });

  describe('createDatabaseStorage', () => {
    it('should create database storage', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ message: 'Created.' }));
      const result = await client.createDatabaseStorage('db-uuid', {
        type: 'persistent',
        mount_path: '/data',
      });
      expect(result).toEqual({ message: 'Created.' });
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/databases/db-uuid/storages',
        expect.objectContaining({ method: 'POST' }),
      );
    });
  });

  describe('updateDatabaseStorage', () => {
    it('should update database storage', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ message: 'Updated.' }));
      const result = await client.updateDatabaseStorage('db-uuid', {
        type: 'persistent',
        name: 'new-name',
      });
      expect(result).toEqual({ message: 'Updated.' });
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/databases/db-uuid/storages',
        expect.objectContaining({ method: 'PATCH' }),
      );
    });
  });

  describe('deleteDatabaseStorage', () => {
    it('should delete database storage', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ message: 'Deleted.' }));
      const result = await client.deleteDatabaseStorage('db-uuid', 'stor-uuid');
      expect(result).toEqual({ message: 'Deleted.' });
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/databases/db-uuid/storages/stor-uuid',
        expect.objectContaining({ method: 'DELETE' }),
      );
    });
  });

  // ===========================================================================
  // Delete Backup Execution endpoint
  // ===========================================================================

  describe('deleteBackupExecution', () => {
    it('should delete a backup execution', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ message: 'Deleted.' }));
      const result = await client.deleteBackupExecution('db-uuid', 'backup-uuid', 'exec-uuid');
      expect(result).toEqual({ message: 'Deleted.' });
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/databases/db-uuid/backups/backup-uuid/executions/exec-uuid',
        expect.objectContaining({ method: 'DELETE' }),
      );
    });
  });

  // ===========================================================================
  // Service Environment Variable bulk endpoint
  // ===========================================================================

  describe('bulkUpdateServiceEnvVars', () => {
    it('should bulk update service env vars', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ message: 'Bulk updated.' }));
      const result = await client.bulkUpdateServiceEnvVars('svc-uuid', {
        data: [{ key: 'A', value: '1' }],
      });
      expect(result).toEqual({ message: 'Bulk updated.' });
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/services/svc-uuid/envs/bulk',
        expect.objectContaining({ method: 'PATCH' }),
      );
    });
  });

  // ===========================================================================
  // Service Storage endpoints
  // ===========================================================================

  describe('listServiceStorages', () => {
    it('should list service storages', async () => {
      const mockData = { persistent_storages: [], file_storages: [] };
      mockFetch.mockResolvedValueOnce(mockResponse(mockData));
      const result = await client.listServiceStorages('svc-uuid');
      expect(result).toEqual(mockData);
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/services/svc-uuid/storages',
        expect.any(Object),
      );
    });
  });

  describe('createServiceStorage', () => {
    it('should create service storage', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ message: 'Created.' }));
      const result = await client.createServiceStorage('svc-uuid', {
        type: 'file',
        mount_path: '/config',
      });
      expect(result).toEqual({ message: 'Created.' });
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/services/svc-uuid/storages',
        expect.objectContaining({ method: 'POST' }),
      );
    });
  });

  describe('updateServiceStorage', () => {
    it('should update service storage', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ message: 'Updated.' }));
      const result = await client.updateServiceStorage('svc-uuid', {
        type: 'file',
        content: 'new content',
      });
      expect(result).toEqual({ message: 'Updated.' });
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/services/svc-uuid/storages',
        expect.objectContaining({ method: 'PATCH' }),
      );
    });
  });

  describe('deleteServiceStorage', () => {
    it('should delete service storage', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ message: 'Deleted.' }));
      const result = await client.deleteServiceStorage('svc-uuid', 'stor-uuid');
      expect(result).toEqual({ message: 'Deleted.' });
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/services/svc-uuid/storages/stor-uuid',
        expect.objectContaining({ method: 'DELETE' }),
      );
    });
  });

  // ===========================================================================
  // Service Scheduled Task endpoints
  // ===========================================================================

  describe('listServiceScheduledTasks', () => {
    it('should list service scheduled tasks', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse([]));
      const result = await client.listServiceScheduledTasks('svc-uuid');
      expect(result).toEqual([]);
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/services/svc-uuid/scheduled-tasks',
        expect.any(Object),
      );
    });
  });

  describe('createServiceScheduledTask', () => {
    it('should create a service scheduled task', async () => {
      const mockTask = {
        id: 1,
        uuid: 'task-1',
        name: 'cleanup',
        command: 'rm -rf /tmp/*',
        frequency: '0 0 * * *',
        enabled: true,
        timeout: 300,
        created_at: '2024-01-01',
        updated_at: '2024-01-01',
      };
      mockFetch.mockResolvedValueOnce(mockResponse(mockTask));
      const result = await client.createServiceScheduledTask('svc-uuid', {
        name: 'cleanup',
        command: 'rm -rf /tmp/*',
        frequency: '0 0 * * *',
      });
      expect(result).toEqual(mockTask);
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/services/svc-uuid/scheduled-tasks',
        expect.objectContaining({ method: 'POST' }),
      );
    });
  });

  describe('updateServiceScheduledTask', () => {
    it('should update a service scheduled task', async () => {
      const mockTask = {
        id: 1,
        uuid: 'task-1',
        name: 'cleanup-v2',
        command: 'rm -rf /tmp/*',
        frequency: '0 0 * * *',
        enabled: true,
        timeout: 600,
        created_at: '2024-01-01',
        updated_at: '2024-01-01',
      };
      mockFetch.mockResolvedValueOnce(mockResponse(mockTask));
      const result = await client.updateServiceScheduledTask('svc-uuid', 'task-1', {
        timeout: 600,
      });
      expect(result).toEqual(mockTask);
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/services/svc-uuid/scheduled-tasks/task-1',
        expect.objectContaining({ method: 'PATCH' }),
      );
    });
  });

  describe('deleteServiceScheduledTask', () => {
    it('should delete a service scheduled task', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ message: 'Deleted.' }));
      const result = await client.deleteServiceScheduledTask('svc-uuid', 'task-1');
      expect(result).toEqual({ message: 'Deleted.' });
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/services/svc-uuid/scheduled-tasks/task-1',
        expect.objectContaining({ method: 'DELETE' }),
      );
    });
  });

  describe('listServiceScheduledTaskExecutions', () => {
    it('should list service task executions', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse([]));
      const result = await client.listServiceScheduledTaskExecutions('svc-uuid', 'task-1');
      expect(result).toEqual([]);
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/services/svc-uuid/scheduled-tasks/task-1/executions',
        expect.any(Object),
      );
    });
  });

  // ===========================================================================
  // Hetzner Cloud endpoints
  // ===========================================================================

  describe('listHetznerLocations', () => {
    it('should list Hetzner locations', async () => {
      const mockLocs = [
        {
          id: 1,
          name: 'nbg1',
          description: 'Nuremberg',
          country: 'DE',
          city: 'Nuremberg',
          latitude: 49.45,
          longitude: 11.08,
        },
      ];
      mockFetch.mockResolvedValueOnce(mockResponse(mockLocs));
      const result = await client.listHetznerLocations('token-uuid');
      expect(result).toEqual(mockLocs);
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/hetzner/locations?cloud_provider_token_uuid=token-uuid',
        expect.any(Object),
      );
    });
  });

  describe('listHetznerServerTypes', () => {
    it('should list Hetzner server types', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse([]));
      const result = await client.listHetznerServerTypes('token-uuid');
      expect(result).toEqual([]);
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/hetzner/server-types?cloud_provider_token_uuid=token-uuid',
        expect.any(Object),
      );
    });
  });

  describe('listHetznerImages', () => {
    it('should list Hetzner images', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse([]));
      const result = await client.listHetznerImages('token-uuid');
      expect(result).toEqual([]);
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/hetzner/images?cloud_provider_token_uuid=token-uuid',
        expect.any(Object),
      );
    });
  });

  describe('listHetznerSSHKeys', () => {
    it('should list Hetzner SSH keys', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse([]));
      const result = await client.listHetznerSSHKeys('token-uuid');
      expect(result).toEqual([]);
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/hetzner/ssh-keys?cloud_provider_token_uuid=token-uuid',
        expect.any(Object),
      );
    });
  });

  describe('createHetznerServer', () => {
    it('should create a Hetzner server', async () => {
      const mockResp = { uuid: 'srv-uuid', hetzner_server_id: 12345, ip: '1.2.3.4' };
      mockFetch.mockResolvedValueOnce(mockResponse(mockResp));
      const result = await client.createHetznerServer({
        location: 'nbg1',
        server_type: 'cx11',
        image: 15512617,
        private_key_uuid: 'key-uuid',
      });
      expect(result).toEqual(mockResp);
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/servers/hetzner',
        expect.objectContaining({ method: 'POST' }),
      );
    });
  });

  // ===========================================================================
  // GitHub App Repository endpoints
  // ===========================================================================

  describe('listGitHubAppRepositories', () => {
    it('should list GitHub App repositories', async () => {
      const mockRepos = [
        {
          id: 1,
          name: 'my-repo',
          full_name: 'org/my-repo',
          private: true,
          html_url: 'https://github.com/org/my-repo',
          default_branch: 'main',
        },
      ];
      mockFetch.mockResolvedValueOnce(mockResponse({ repositories: mockRepos }));
      const result = await client.listGitHubAppRepositories(123);
      expect(result).toEqual(mockRepos);
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/github-apps/123/repositories',
        expect.any(Object),
      );
    });

    it('should return empty array when no repositories', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({}));
      const result = await client.listGitHubAppRepositories(123);
      expect(result).toEqual([]);
    });
  });

  describe('listGitHubAppBranches', () => {
    it('should list branches for a repo', async () => {
      const mockBranches = [{ name: 'main' }, { name: 'develop' }];
      mockFetch.mockResolvedValueOnce(mockResponse(mockBranches));
      const result = await client.listGitHubAppBranches(123, 'org', 'my-repo');
      expect(result).toEqual(mockBranches);
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/github-apps/123/repositories/org/my-repo/branches',
        expect.any(Object),
      );
    });
  });

  // ===========================================================================
  // Resources endpoint
  // ===========================================================================

  describe('listResources', () => {
    const fluffyResource = {
      uuid: 'r1',
      name: 'my-app',
      type: 'application',
      status: 'running:healthy',
      // ---- fluff that the essential projection should drop ----
      id: 6,
      config_hash: 'd1b84af30038c5902cced139b19e5f6f',
      build_pack: 'dockerfile',
      health_check_path: '/',
      ports_exposes: '3500',
      dockerfile_location: '/Dockerfile',
      custom_labels: 'dHJhZWZpa...',
      docker_compose: null,
    };

    it('returns essential projection by default (uuid/name/type/status only)', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse([fluffyResource]));
      const result = await client.listResources();
      expect(result).toEqual([
        { uuid: 'r1', name: 'my-app', type: 'application', status: 'running:healthy' },
      ]);
      const [first] = result;
      expect(Object.keys(first).sort()).toEqual(['name', 'status', 'type', 'uuid']);
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/resources',
        expect.any(Object),
      );
    });

    it('omits status when the resource has none', async () => {
      const noStatus: Record<string, unknown> = { ...fluffyResource };
      delete noStatus.status;
      mockFetch.mockResolvedValueOnce(mockResponse([noStatus]));
      const result = await client.listResources();
      expect(result).toEqual([{ uuid: 'r1', name: 'my-app', type: 'application' }]);
      expect('status' in result[0]).toBe(false);
    });

    it('returns the full Coolify payload when include_full is true (sensitive fields masked)', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse([fluffyResource]));
      const result = await client.listResources({ include_full: true });
      // custom_labels is masked by default since #209; everything else round-trips
      expect(result).toEqual([{ ...fluffyResource, custom_labels: '***' }]);
      const [first] = result as Array<Record<string, unknown>>;
      expect(first.config_hash).toBe(fluffyResource.config_hash);
    });

    it('round-trips the raw payload with include_full + reveal', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse([fluffyResource]));
      const result = await client.listResources({ include_full: true, reveal: true });
      expect(result).toEqual([fluffyResource]);
      const [first] = result as Array<Record<string, unknown>>;
      expect(first.custom_labels).toBe(fluffyResource.custom_labels);
    });

    it('treats include_full=false as the default essential projection', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse([fluffyResource]));
      const result = await client.listResources({ include_full: false });
      expect(Object.keys(result[0]).sort()).toEqual(['name', 'status', 'type', 'uuid']);
    });

    it('returns [] on an empty payload (default projection)', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse([]));
      const result = await client.listResources();
      expect(result).toEqual([]);
    });

    it('returns [] on an empty payload (include_full=true, mask path)', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse([]));
      const result = await client.listResources({ include_full: true });
      expect(result).toEqual([]);
    });

    it('drops status when Coolify returns a non-string shape (defensive)', async () => {
      // Hypothetical future Coolify divergence: status emitted as an object/null.
      // The essential projection must not propagate a non-string into a `string`-typed field.
      const objStatus = { ...fluffyResource, status: { state: 'running', healthy: true } };
      mockFetch.mockResolvedValueOnce(mockResponse([objStatus]));
      const result = await client.listResources();
      expect(result).toEqual([{ uuid: 'r1', name: 'my-app', type: 'application' }]);
      expect('status' in result[0]).toBe(false);
    });

    describe('sensitive-field masking on include_full', () => {
      const sensitiveResource = {
        ...fluffyResource,
        manual_webhook_secret_github: 'real-github-secret',
        manual_webhook_secret_gitlab: 'real-gitlab-secret',
        manual_webhook_secret_gitea: 'real-gitea-secret',
        manual_webhook_secret_bitbucket: 'real-bitbucket-secret',
        http_basic_auth_password: 'real-basic-auth-pwd',
      };

      it('masks webhook secrets and basic-auth password by default on include_full=true', async () => {
        mockFetch.mockResolvedValueOnce(mockResponse([sensitiveResource]));
        const [first] = (await client.listResources({ include_full: true })) as Array<
          Record<string, unknown>
        >;
        expect(first.manual_webhook_secret_github).toBe('***');
        expect(first.manual_webhook_secret_gitlab).toBe('***');
        expect(first.manual_webhook_secret_gitea).toBe('***');
        expect(first.manual_webhook_secret_bitbucket).toBe('***');
        expect(first.http_basic_auth_password).toBe('***');
        expect(first.config_hash).toBe(sensitiveResource.config_hash);
      });

      it('round-trips plaintext when reveal=true', async () => {
        mockFetch.mockResolvedValueOnce(mockResponse([sensitiveResource]));
        const [first] = (await client.listResources({
          include_full: true,
          reveal: true,
        })) as Array<Record<string, unknown>>;
        expect(first.manual_webhook_secret_github).toBe('real-github-secret');
        expect(first.http_basic_auth_password).toBe('real-basic-auth-pwd');
      });

      it('leaves null secret values untouched (Coolify uses null when unset)', async () => {
        const noSecrets = {
          ...fluffyResource,
          manual_webhook_secret_github: null,
          manual_webhook_secret_gitlab: null,
          manual_webhook_secret_gitea: null,
          manual_webhook_secret_bitbucket: null,
          http_basic_auth_password: null,
        };
        mockFetch.mockResolvedValueOnce(mockResponse([noSecrets]));
        const [first] = (await client.listResources({ include_full: true })) as Array<
          Record<string, unknown>
        >;
        expect(first.manual_webhook_secret_github).toBeNull();
        expect(first.http_basic_auth_password).toBeNull();
      });

      it('reveal=true on the default projection is a no-op (no fluff to reveal)', async () => {
        mockFetch.mockResolvedValueOnce(mockResponse([sensitiveResource]));
        const result = await client.listResources({ reveal: true });
        expect(Object.keys(result[0]).sort()).toEqual(['name', 'status', 'type', 'uuid']);
      });

      // #209 — database rows on /resources serialize their passwords decrypted
      // (no Coolify model defines $hidden; encrypted casts decrypt on toArray).
      it('masks database password fields on include_full=true (#209)', async () => {
        const dbResource = {
          ...fluffyResource,
          postgres_password: 'pg-secret',
          mysql_password: 'my-secret',
          mysql_root_password: 'my-root-secret',
          mariadb_password: 'maria-secret',
          mariadb_root_password: 'maria-root-secret',
          mongo_initdb_root_password: 'mongo-secret',
          redis_password: 'redis-secret',
          keydb_password: 'keydb-secret',
          dragonfly_password: 'dragonfly-secret',
          clickhouse_admin_password: 'click-secret',
        };
        mockFetch.mockResolvedValueOnce(mockResponse([dbResource]));
        const [first] = (await client.listResources({ include_full: true })) as Array<
          Record<string, unknown>
        >;
        expect(first.postgres_password).toBe('***');
        expect(first.mysql_password).toBe('***');
        expect(first.mysql_root_password).toBe('***');
        expect(first.mariadb_password).toBe('***');
        expect(first.mariadb_root_password).toBe('***');
        expect(first.mongo_initdb_root_password).toBe('***');
        expect(first.redis_password).toBe('***');
        expect(first.keydb_password).toBe('***');
        expect(first.dragonfly_password).toBe('***');
        expect(first.clickhouse_admin_password).toBe('***');
      });

      // #209 — internal/external_db_url appends embed the password in a
      // connection URL on every db type; Redis's password leaks ONLY here.
      it('masks internal_db_url and external_db_url on include_full=true (#209)', async () => {
        const redisResource = {
          ...fluffyResource,
          internal_db_url: 'redis://default:redis-secret@abc123:6379/0',
          external_db_url: 'redis://default:redis-secret@db.example.com:6379/0',
        };
        mockFetch.mockResolvedValueOnce(mockResponse([redisResource]));
        const [first] = (await client.listResources({ include_full: true })) as Array<
          Record<string, unknown>
        >;
        expect(first.internal_db_url).toBe('***');
        expect(first.external_db_url).toBe('***');
      });

      // #209 — Coolify resolves SERVICE_PASSWORD_* into docker_compose, and
      // Traefik basic-auth labels in custom_labels carry htpasswd hashes.
      it('masks compose bodies and custom_labels on include_full=true (#209)', async () => {
        const serviceResource = {
          ...fluffyResource,
          docker_compose_raw: 'c2VydmljZXM6IHt9',
          docker_compose: 'services:\n  db:\n    environment:\n      PASSWORD: resolved',
          docker_compose_pr_raw: 'c2VydmljZXM6IHt9',
          docker_compose_pr: 'services: {}',
          custom_labels: 'dHJhZWZpay5iYXNpY2F1dGg9aHRwYXNzd2Q=',
        };
        mockFetch.mockResolvedValueOnce(mockResponse([serviceResource]));
        const [first] = (await client.listResources({ include_full: true })) as Array<
          Record<string, unknown>
        >;
        expect(first.docker_compose_raw).toBe('***');
        expect(first.docker_compose).toBe('***');
        expect(first.docker_compose_pr_raw).toBe('***');
        expect(first.docker_compose_pr).toBe('***');
        expect(first.custom_labels).toBe('***');
      });

      // #209 — defensive: v4.1.2 never inlines environment_variables[] on
      // /resources rows, but if a version/fork does, the nested copy must not
      // bypass the env_vars pipeline's masking.
      it('masks value/real_value on a nested environment_variables[] collection (#209)', async () => {
        const withNestedEnvs = {
          ...fluffyResource,
          environment_variables: [
            { uuid: 'env-1', key: 'API_KEY', value: 'plain-secret', real_value: 'real-secret' },
            { uuid: 'env-2', key: 'EMPTY', value: null },
          ],
        };
        mockFetch.mockResolvedValueOnce(mockResponse([withNestedEnvs]));
        const [first] = (await client.listResources({ include_full: true })) as Array<
          Record<string, unknown>
        >;
        const envs = first.environment_variables as Array<Record<string, unknown>>;
        expect(envs[0].key).toBe('API_KEY');
        expect(envs[0].value).toBe('***');
        expect(envs[0].real_value).toBe('***');
        expect(envs[1].value).toBeNull();
      });

      it('passes non-object environment_variables entries through untouched', async () => {
        // Defensive-walker guard: if a Coolify version emits something other
        // than objects in the collection, don't crash and don't alter it.
        const weird = {
          ...fluffyResource,
          environment_variables: [null, 'FOO=bar', { uuid: 'env-1', key: 'K', value: 'v' }],
        };
        mockFetch.mockResolvedValueOnce(mockResponse([weird]));
        const [first] = (await client.listResources({ include_full: true })) as Array<
          Record<string, unknown>
        >;
        const envs = first.environment_variables as Array<unknown>;
        expect(envs[0]).toBeNull();
        expect(envs[1]).toBe('FOO=bar');
        expect((envs[2] as Record<string, unknown>).value).toBe('***');
      });

      it('reveal=true round-trips the #209 fields as plaintext', async () => {
        const dbResource = {
          ...fluffyResource,
          postgres_password: 'pg-secret',
          internal_db_url: 'postgres://u:pg-secret@host:5432/db',
          docker_compose: 'services: {}',
          environment_variables: [{ uuid: 'env-1', key: 'API_KEY', value: 'plain-secret' }],
        };
        mockFetch.mockResolvedValueOnce(mockResponse([dbResource]));
        const [first] = (await client.listResources({
          include_full: true,
          reveal: true,
        })) as Array<Record<string, unknown>>;
        expect(first.postgres_password).toBe('pg-secret');
        expect(first.internal_db_url).toBe('postgres://u:pg-secret@host:5432/db');
        expect(first.docker_compose).toBe('services: {}');
        expect((first.environment_variables as Array<Record<string, unknown>>)[0].value).toBe(
          'plain-secret',
        );
      });
    });
  });

  // ===========================================================================
  // Health endpoint
  // ===========================================================================

  describe('getHealth', () => {
    it('should check API health', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ message: 'OK' }));
      const result = await client.getHealth();
      expect(result).toEqual({ message: 'OK' });
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/health',
        expect.any(Object),
      );
    });
  });

  // ===========================================================================
  // API Enable/Disable endpoints
  // ===========================================================================

  describe('enableApi', () => {
    it('should enable the API', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ message: 'API enabled.' }));
      const result = await client.enableApi();
      expect(result).toEqual({ message: 'API enabled.' });
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/enable',
        expect.objectContaining({ method: 'POST' }),
      );
    });
  });

  describe('disableApi', () => {
    it('should disable the API', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ message: 'API disabled.' }));
      const result = await client.disableApi();
      expect(result).toEqual({ message: 'API disabled.' });
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/disable',
        expect.objectContaining({ method: 'POST' }),
      );
    });
  });

  // ===========================================================================
  // Coolify v4.2 GET-to-POST compatibility (issue #292)
  //
  // v4.2 moved state-changing endpoints to POST. Three of them (/enable,
  // /disable, /servers/{uuid}/validate) were GET-only before v4.2, so neither
  // method works across both eras — the client sends POST and retries with GET
  // on a 405. The rest were already `Route::match(['get','post'])` upstream and
  // send POST unconditionally.
  // ===========================================================================

  describe('v4.2 method compatibility', () => {
    /** A v4.2-style 405 from upstream's `post_required` handler. */
    const methodNotAllowed = (): Response =>
      mockResponse({ message: 'This endpoint has changed to a POST request.' }, false, 405);

    /** A pre-v4.2 405: Laravel rejecting POST on a GET-only route. */
    const laravelMethodNotAllowed = (): Response =>
      mockResponse(
        { message: 'The POST method is not supported for this route. Supported methods: GET.' },
        false,
        405,
      );

    it('sends POST for endpoints that accepted POST before v4.2 (no fallback needed)', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ message: 'Deployment queued.' }));
      await client.deployByTagOrUuid('my-tag', false);

      expect(mockFetch).toHaveBeenCalledTimes(1);
      expect(mockFetch).toHaveBeenCalledWith(
        expect.stringContaining('/api/v1/deploy?tag=my-tag'),
        expect.objectContaining({ method: 'POST' }),
      );
    });

    it('tries POST first on a diverged endpoint and does not retry when it succeeds', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ uuid: 'server-uuid' }));
      await client.validateServer('server-uuid');

      expect(mockFetch).toHaveBeenCalledTimes(1);
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/api/v1/servers/server-uuid/validate',
        expect.objectContaining({ method: 'POST' }),
      );
    });

    /** What Coolify's catch-all route actually returns for an unmatched method. */
    const catchAllNotFound = (): Response =>
      mockResponse({ message: 'Not found.', docs: 'https://coolify.io/docs' }, false, 404);

    // The bug this suite missed first time round: Coolify ends routes/api.php
    // with `Route::any('/{any}', ...)` returning 404, which swallows an
    // unmatched method+path before Laravel can raise a 405. A real 4.1.2
    // instance therefore answers POST with 404, and a 405-only fallback never
    // fired — breaking enable/disable/validate on exactly the versions the
    // fallback existed to support. Confirmed live, not from the spec.
    it('does NOT fall back on a controller 404, which is a real answer', async () => {
      // A controller's "not found" has no `docs` key — that is the catch-all's
      // signature. Retrying it would waste a request and replace a specific
      // message with a routing one.
      mockFetch.mockResolvedValueOnce(mockResponse({ message: 'Server not found.' }, false, 404));

      await expect(client.validateServer('missing')).rejects.toThrow('Server not found.');
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    it('exposes the parsed body on CoolifyApiError so callers can tell the two apart', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ message: 'Server not found.' }, false, 404));

      const error = (await client.validateServer('missing').catch((e: unknown) => e)) as {
        status: number;
        body: unknown;
      };

      expect(error.status).toBe(404);
      expect(error.body).toEqual({ message: 'Server not found.' });
    });

    it('falls back to GET on the 404 a pre-v4.2 catch-all actually returns', async () => {
      mockFetch
        .mockResolvedValueOnce(catchAllNotFound())
        .mockResolvedValueOnce(mockResponse({ message: 'API enabled.' }));

      await expect(client.enableApi()).resolves.toEqual({ message: 'API enabled.' });
      expect(mockFetch).toHaveBeenNthCalledWith(
        1,
        'http://localhost:3000/api/v1/enable',
        expect.objectContaining({ method: 'POST' }),
      );
      expect(mockFetch).toHaveBeenNthCalledWith(
        2,
        'http://localhost:3000/api/v1/enable',
        expect.objectContaining({ method: 'GET' }),
      );
    });

    it('reports the catch-all 404 when the GET retry is rejected too', async () => {
      mockFetch.mockResolvedValueOnce(catchAllNotFound()).mockResolvedValueOnce(catchAllNotFound());

      await expect(client.validateServer('missing')).rejects.toThrow('Not found.');
      expect(mockFetch).toHaveBeenCalledTimes(2);
    });

    it('does not treat a non-JSON 404 as a routing rejection', async () => {
      // A proxy returning an HTML 404 parses to a string, not an object. Better
      // to surface it than to silently retry and mask whatever is in front of
      // Coolify.
      mockFetch.mockResolvedValueOnce(
        mockResponse('<html>404</html>', false, 404, 'text/html; charset=utf-8'),
      );

      await expect(client.validateServer('x')).rejects.toThrow();
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    it('detects the catch-all by message when the docs key is absent', async () => {
      mockFetch
        .mockResolvedValueOnce(mockResponse({ message: 'Not found.' }, false, 404))
        .mockResolvedValueOnce(mockResponse({ message: 'API enabled.' }));

      await expect(client.enableApi()).resolves.toEqual({ message: 'API enabled.' });
      expect(mockFetch).toHaveBeenCalledTimes(2);
    });

    it('self-heals through a catch-all 404, which is the path a live box takes', async () => {
      // The other self-heal tests use a 405, but a real pre-4.2 instance never
      // returns one — so this is the branch that actually runs in production.
      mockFetch
        .mockResolvedValueOnce(catchAllNotFound())
        .mockResolvedValueOnce(mockResponse({ uuid: 'a' }));
      await client.validateServer('a');
      expect(mockFetch).toHaveBeenCalledTimes(2);

      // Instance upgraded: the remembered GET now hits the v4.2 post_required 405.
      mockFetch
        .mockResolvedValueOnce(methodNotAllowed())
        .mockResolvedValueOnce(mockResponse({ uuid: 'b' }));
      await expect(client.validateServer('b')).resolves.toEqual({ uuid: 'b' });
      expect(mockFetch).toHaveBeenNthCalledWith(
        4,
        'http://localhost:3000/api/v1/servers/b/validate',
        expect.objectContaining({ method: 'POST' }),
      );
    });

    it('caches the fallback after a 404 probe, like the 405 path', async () => {
      mockFetch
        .mockResolvedValueOnce(catchAllNotFound())
        .mockResolvedValueOnce(mockResponse({ uuid: 'a' }))
        .mockResolvedValueOnce(mockResponse({ uuid: 'b' }));

      await client.validateServer('a');
      await client.validateServer('b');

      expect(mockFetch).toHaveBeenCalledTimes(3);
      expect(mockFetch).toHaveBeenNthCalledWith(
        3,
        'http://localhost:3000/api/v1/servers/b/validate',
        expect.objectContaining({ method: 'GET' }),
      );
    });

    it('falls back to GET when a pre-v4.2 instance rejects POST with 405', async () => {
      mockFetch
        .mockResolvedValueOnce(laravelMethodNotAllowed())
        .mockResolvedValueOnce(mockResponse({ uuid: 'server-uuid' }));

      const result = await client.validateServer('server-uuid');

      expect(result).toEqual({ uuid: 'server-uuid' });
      expect(mockFetch).toHaveBeenCalledTimes(2);
      expect(mockFetch).toHaveBeenNthCalledWith(
        1,
        'http://localhost:3000/api/v1/servers/server-uuid/validate',
        expect.objectContaining({ method: 'POST' }),
      );
      expect(mockFetch).toHaveBeenNthCalledWith(
        2,
        'http://localhost:3000/api/v1/servers/server-uuid/validate',
        expect.objectContaining({ method: 'GET' }),
      );
    });

    it('remembers the fallback so the POST probe is paid at most once per endpoint', async () => {
      mockFetch
        .mockResolvedValueOnce(laravelMethodNotAllowed())
        .mockResolvedValueOnce(mockResponse({ uuid: 'a' }))
        .mockResolvedValueOnce(mockResponse({ uuid: 'b' }));

      await client.validateServer('a');
      await client.validateServer('b');

      // 2 calls for the first (probe + fallback), 1 for the second: GET straight away.
      expect(mockFetch).toHaveBeenCalledTimes(3);
      expect(mockFetch).toHaveBeenNthCalledWith(
        3,
        'http://localhost:3000/api/v1/servers/b/validate',
        expect.objectContaining({ method: 'GET' }),
      );
    });

    it('caches per endpoint, not globally', async () => {
      mockFetch
        .mockResolvedValueOnce(laravelMethodNotAllowed())
        .mockResolvedValueOnce(mockResponse({ message: 'API enabled.' }))
        .mockResolvedValueOnce(mockResponse({ message: 'API disabled.' }));

      await client.enableApi();
      await client.disableApi();

      // /disable has not been probed yet, so it still tries POST first.
      expect(mockFetch).toHaveBeenNthCalledWith(
        3,
        'http://localhost:3000/api/v1/disable',
        expect.objectContaining({ method: 'POST' }),
      );
    });

    it('falls back for the v4.2-style 405 body too (defensive, direction-agnostic)', async () => {
      mockFetch
        .mockResolvedValueOnce(methodNotAllowed())
        .mockResolvedValueOnce(mockResponse({ message: 'API enabled.' }));

      await expect(client.enableApi()).resolves.toEqual({ message: 'API enabled.' });
      expect(mockFetch).toHaveBeenCalledTimes(2);
    });

    it('does NOT retry on failures other than 404/405, so a real error is never re-fired', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ message: 'Validation failed.' }, false, 422));

      await expect(client.validateServer('bad')).rejects.toThrow('Validation failed.');
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    it('does not retry a 500, which may mean the action partially ran', async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({}, false, 500));

      await expect(client.enableApi()).rejects.toThrow('HTTP 500');
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    it('says Coolify v4.5 removed /enable when both methods hit the routing 404', async () => {
      // Live on 4.7.10: POST and GET /enable both fall to the catch-all 404,
      // which on its own reads as "Not found." with no way forward.
      const catchAll = { message: 'Not found.', docs: 'https://coolify.io/docs' };
      mockFetch
        .mockResolvedValueOnce(mockResponse(catchAll, false, 404))
        .mockResolvedValueOnce(mockResponse(catchAll, false, 404));

      await expect(client.enableApi()).rejects.toThrow(/v4\.5 removed.*Coolify UI/);
    });

    it('reports the GET error when the GET reached a controller', async () => {
      mockFetch
        .mockResolvedValueOnce(catchAllNotFound())
        .mockResolvedValueOnce(mockResponse({ message: 'Server not found.' }, false, 404));

      // The POST was a routing miss and says nothing about the request. The GET
      // is the only one that reached a controller, so its message is the answer.
      await expect(client.validateServer('bad-uuid')).rejects.toThrow('Server not found.');
      expect(mockFetch).toHaveBeenCalledTimes(2);
    });

    it('reports the POST error only when neither method routed', async () => {
      mockFetch
        .mockResolvedValueOnce(laravelMethodNotAllowed())
        .mockResolvedValueOnce(catchAllNotFound());

      await expect(client.validateServer('server-uuid')).rejects.toThrow(
        'The POST method is not supported',
      );
      expect(mockFetch).toHaveBeenCalledTimes(2);
    });

    it('re-probes POST when a remembered GET starts 405ing (instance upgraded mid-session)', async () => {
      // Learn the legacy GET against a pre-4.2 instance...
      mockFetch
        .mockResolvedValueOnce(laravelMethodNotAllowed())
        .mockResolvedValueOnce(mockResponse({ uuid: 'a' }));
      await client.validateServer('a');
      expect(mockFetch).toHaveBeenCalledTimes(2);

      // ...then the instance is upgraded to v4.2, so the remembered GET now 405s.
      mockFetch
        .mockResolvedValueOnce(methodNotAllowed())
        .mockResolvedValueOnce(mockResponse({ uuid: 'b' }));
      await expect(client.validateServer('b')).resolves.toEqual({ uuid: 'b' });

      // Call 3 is the stale GET, call 4 re-probes POST rather than 405ing forever.
      expect(mockFetch).toHaveBeenNthCalledWith(
        3,
        'http://localhost:3000/api/v1/servers/b/validate',
        expect.objectContaining({ method: 'GET' }),
      );
      expect(mockFetch).toHaveBeenNthCalledWith(
        4,
        'http://localhost:3000/api/v1/servers/b/validate',
        expect.objectContaining({ method: 'POST' }),
      );

      // The stale preference is gone, so the next call goes straight to POST.
      mockFetch.mockResolvedValueOnce(mockResponse({ uuid: 'c' }));
      await client.validateServer('c');
      expect(mockFetch).toHaveBeenNthCalledWith(
        5,
        'http://localhost:3000/api/v1/servers/c/validate',
        expect.objectContaining({ method: 'POST' }),
      );
    });

    it('propagates a genuine failure from a remembered GET without re-probing POST', async () => {
      mockFetch
        .mockResolvedValueOnce(laravelMethodNotAllowed())
        .mockResolvedValueOnce(mockResponse({ uuid: 'a' }));
      await client.validateServer('a');

      // 422 rather than 404: a 404 is now treated as a method rejection, since
      // Coolify's catch-all returns 404 for an unmatched method.
      mockFetch.mockResolvedValueOnce(mockResponse({ message: 'Validation failed.' }, false, 422));
      await expect(client.validateServer('bad')).rejects.toThrow('Validation failed.');

      // 2 for the initial probe + 1 GET. No POST re-probe on a genuine error.
      expect(mockFetch).toHaveBeenCalledTimes(3);
    });

    it('does not cache the fallback when the GET retry also fails', async () => {
      mockFetch
        .mockResolvedValueOnce(laravelMethodNotAllowed())
        .mockResolvedValueOnce(mockResponse({}, false, 500))
        .mockResolvedValueOnce(mockResponse({ uuid: 'server-uuid' }));

      // The GET reached a controller (a 500 is not a routing rejection), so its
      // error is the one reported.
      await expect(client.validateServer('server-uuid')).rejects.toThrow('HTTP 500');
      await client.validateServer('server-uuid');

      // Third call probes POST again rather than trusting an unproven fallback.
      expect(mockFetch).toHaveBeenNthCalledWith(
        3,
        'http://localhost:3000/api/v1/servers/server-uuid/validate',
        expect.objectContaining({ method: 'POST' }),
      );
    });
  });
});

describe('tags (#298)', () => {
  let client: CoolifyClient;

  beforeEach(() => {
    mockFetch.mockReset();
    global.fetch = mockFetch as unknown as typeof fetch;
    client = new CoolifyClient({
      baseUrl: 'http://localhost:3000',
      accessToken: 'test-api-key',
    });
  });

  it('lists every tag on the instance', async () => {
    mockFetch.mockResolvedValueOnce(mockResponse([{ uuid: 't1', name: 'prod' }]));

    await expect(client.listTags()).resolves.toEqual([{ uuid: 't1', name: 'prod' }]);
    expect(mockFetch).toHaveBeenCalledWith('http://localhost:3000/api/v1/tags', expect.any(Object));
  });

  it.each([
    ['listApplicationTags', 'applications'],
    ['listDatabaseTags', 'databases'],
    ['listServiceTags', 'services'],
  ] as const)('%s hits /%s/{uuid}/tags', async (method, segment) => {
    mockFetch.mockResolvedValueOnce(mockResponse([]));

    await client[method]('res-uuid');

    expect(mockFetch).toHaveBeenCalledWith(
      `http://localhost:3000/api/v1/${segment}/res-uuid/tags`,
      expect.any(Object),
    );
  });

  it.each([
    ['attachApplicationTags', 'applications'],
    ['attachDatabaseTags', 'databases'],
    ['attachServiceTags', 'services'],
  ] as const)('%s POSTs tag_names to /%s/{uuid}/tags', async (method, segment) => {
    mockFetch.mockResolvedValueOnce(mockResponse([{ uuid: 't1', name: 'prod' }]));

    await client[method]('res-uuid', { tag_names: ['prod', 'eu'] });

    expect(mockFetch).toHaveBeenCalledWith(
      `http://localhost:3000/api/v1/${segment}/res-uuid/tags`,
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ tag_names: ['prod', 'eu'] }),
      }),
    );
  });

  it.each([
    ['detachApplicationTag', 'applications'],
    ['detachDatabaseTag', 'databases'],
    ['detachServiceTag', 'services'],
  ] as const)('%s DELETEs /%s/{uuid}/tags/{tag_uuid}', async (method, segment) => {
    mockFetch.mockResolvedValueOnce(mockResponse({ message: 'ok' }));

    await client[method]('res-uuid', 'tag-uuid');

    expect(mockFetch).toHaveBeenCalledWith(
      `http://localhost:3000/api/v1/${segment}/res-uuid/tags/tag-uuid`,
      expect.objectContaining({ method: 'DELETE' }),
    );
  });
});

describe('isRunningStatus', () => {
  it('counts the running and healthy composite statuses', () => {
    expect(isRunningStatus('running')).toBe(true);
    expect(isRunningStatus('running:healthy')).toBe(true);
    expect(isRunningStatus('degraded:healthy')).toBe(true);
  });

  it('counts running:unhealthy — up but failing checks is still up', () => {
    // An emergency stop should still take down an application that is running
    // and failing its health checks.
    expect(isRunningStatus('running:unhealthy')).toBe(true);
  });

  it('does not count exited:unhealthy, despite it containing "healthy"', () => {
    // The substring trap: 'unhealthy' contains 'healthy'. Inside stopAllApps
    // this only cost a no-op stop, but shared with the #261 prompt it named
    // already-dead applications in a dialog whose job is to be accurate.
    expect(isRunningStatus('exited:unhealthy')).toBe(false);
    expect(isRunningStatus('exited')).toBe(false);
    expect(isRunningStatus('stopped')).toBe(false);
  });

  it('treats a missing status as not running', () => {
    expect(isRunningStatus(undefined)).toBe(false);
    expect(isRunningStatus('')).toBe(false);
  });
});

describe('errorHint', () => {
  it('explains a storage 422, naming host_path as removed in 4.3.22 (#416)', () => {
    const hint = errorHint(422, '/applications/app-uuid/storages');
    expect(hint).toMatch(/host_path.*4\.3\.22/);
    expect(hint).toMatch(/mount_path/);
    expect(errorHint(422, '/databases/db-uuid/storages')).toBe(hint);
    expect(errorHint(422, '/applications/app-uuid/storages/st-uuid/backups')).toBeUndefined();
  });

  it('hints at the command-length limit for a 500 on a scheduled-tasks path', () => {
    expect(errorHint(500, '/applications/app-uuid/scheduled-tasks')).toMatch(/varchar\(255\)/);
    expect(errorHint(500, '/services/svc-uuid/scheduled-tasks/task-uuid')).toMatch(
      /varchar\(255\)/,
    );
  });

  it('does not hint at the command-length limit for a 500 on unrelated paths', () => {
    expect(errorHint(500, '/servers')).toBeUndefined();
  });

  it('hints at the access token for 401 and 403', () => {
    expect(errorHint(401, '/version')).toMatch(/COOLIFY_ACCESS_TOKEN/);
    expect(errorHint(403, '/servers')).toMatch(/COOLIFY_ACCESS_TOKEN/);
  });

  it('mentions the v4.2 Member-role read-only change on 403', () => {
    expect(errorHint(403, '/applications/app-uuid/start')).toMatch(/Member-role/);
  });

  it('hints at the v4.2 GET-to-POST move on a 405', () => {
    expect(errorHint(405, '/servers/server-uuid/validate')).toMatch(/v4\.2/);
    expect(errorHint(405, '/enable')).toMatch(/GET to POST/);
  });

  it('hints at the v4.2 requirement for a 404 on a tag route', () => {
    // Without this the generic uuid hint fires and sends the caller chasing a
    // uuid problem, when the endpoint simply does not exist before v4.2.
    expect(errorHint(404, '/applications/app-uuid/tags')).toMatch(/v4\.2/);
    expect(errorHint(404, '/tags')).toMatch(/v4\.2/);
    expect(errorHint(404, '/services/svc-uuid/tags/tag-uuid')).toMatch(/v4\.2/);
    // Both causes produce an identical 404, so the hint must name both rather
    // than confidently pointing at the wrong one.
    expect(errorHint(404, '/applications/app-uuid/tags')).toMatch(/different resource type/);
  });

  it('hints at the v4.2 requirement for a 404 on a service application route', () => {
    // Sub-application management (PATCH /services/{uuid}/applications/{app_uuid})
    // was added in v4.2.0. Without this hint, the generic uuid mismatch fires.
    expect(errorHint(404, '/services/svc-uuid/applications/app-uuid')).toMatch(/v4\.2/);
    expect(
      errorHint(404, '/services/svc-uuid/applications/app-uuid?force_domain_override=true'),
    ).toMatch(/v4\.2/);
    expect(errorHint(404, '/services/svc-uuid/applications/app-uuid')).toMatch(
      /update_application/,
    );
  });

  it('hints at the v4.2 requirement for a 404 on a service databases route', () => {
    // list_containers calls /applications and /databases in parallel and
    // surfaces whichever 404 loses the race. On a 4.1.2 instance that was
    // routinely /databases, which fell through to the generic uuid-mismatch
    // hint — so the one route users actually hit gave the least useful answer.
    expect(errorHint(404, '/services/svc-uuid/databases')).toMatch(/v4\.2/);
    expect(errorHint(404, '/services/svc-uuid/databases')).toMatch(/list_containers/);
  });

  it('hints at a possible resource-type mismatch for a 404 on a uuid route', () => {
    expect(errorHint(404, '/applications/app-uuid')).toMatch(/different resource type/);
  });

  it('returns undefined for anything else (default passthrough)', () => {
    expect(errorHint(200, '/servers')).toBeUndefined();
    expect(errorHint(422, '/applications/app-uuid')).toBeUndefined();
    expect(errorHint(404, '/health')).toBeUndefined();
  });
});

describe('move between environments (#299)', () => {
  let client: CoolifyClient;

  beforeEach(() => {
    mockFetch.mockClear();
    global.fetch = mockFetch;
    client = new CoolifyClient({
      baseUrl: 'http://localhost:3000',
      accessToken: 'test-api-key',
    });
  });

  // One table because the three endpoints are byte-identical upstream and all
  // three route through the same private helper. A per-type copy of this test
  // would pass while the helper built the wrong path for two of them.
  it.each([
    ['moveApplication' as const, 'applications'],
    ['moveDatabase' as const, 'databases'],
    ['moveService' as const, 'services'],
  ])('%s posts environment_uuid to /%s/{uuid}/move', async (method, collection) => {
    mockFetch.mockResolvedValueOnce(mockResponse({ message: 'Moved successfully.' }));

    await client[method]('res-uuid', 'target-env-uuid');

    expect(mockFetch).toHaveBeenCalledWith(
      `http://localhost:3000/api/v1/${collection}/res-uuid/move`,
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ environment_uuid: 'target-env-uuid' }),
      }),
    );
  });

  it('never retries with GET when the route is absent', async () => {
    // `/move` has no pre-4.2 GET form, so the legacy fallback must not engage.
    // A retry here could only hit the same missing route, and on an instance
    // that DID route it, a second call would be a second move.
    mockFetch.mockResolvedValueOnce(
      mockResponse({ message: 'Not found.', docs: 'https://coolify.io/docs/api' }, false, 404),
    );

    await expect(client.moveApplication('res-uuid', 'target-env-uuid')).rejects.toThrow();

    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(mockFetch).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('surfaces the version hint on the catch-all 404 an older instance returns', async () => {
    mockFetch.mockResolvedValueOnce(
      mockResponse({ message: 'Not found.', docs: 'https://coolify.io/docs/api' }, false, 404),
    );

    await expect(client.moveApplication('res-uuid', 'target-env-uuid')).rejects.toThrow(
      /Coolify v4\.2\+/,
    );
  });
});

describe('volume backup schedules (#305)', () => {
  let client: CoolifyClient;

  beforeEach(() => {
    mockFetch.mockClear();
    global.fetch = mockFetch;
    client = new CoolifyClient({
      baseUrl: 'http://localhost:3000',
      accessToken: 'test-api-key',
    });
  });

  it.each([
    ['setApplicationStorageBackup' as const, 'applications'],
    ['setDatabaseStorageBackup' as const, 'databases'],
    ['setServiceStorageBackup' as const, 'services'],
  ])('%s PUTs the schedule to /%s/{uuid}/storages/{storage}/backups', async (m, collection) => {
    mockFetch.mockResolvedValueOnce(mockResponse({ uuid: 'b1', message: 'ok' }));

    await client[m]('res-1', 'stor-1', { frequency: '0 2 * * *' });

    expect(mockFetch).toHaveBeenCalledWith(
      `http://localhost:3000/api/v1/${collection}/res-1/storages/stor-1/backups`,
      expect.objectContaining({ method: 'PUT' }),
    );
  });

  it.each([
    ['deleteApplicationStorageBackup' as const, 'applications'],
    ['deleteDatabaseStorageBackup' as const, 'databases'],
    ['deleteServiceStorageBackup' as const, 'services'],
  ])('%s DELETEs /%s/{uuid}/storages/{storage}/backups', async (m, collection) => {
    mockFetch.mockResolvedValueOnce(mockResponse({ message: 'deleted' }));

    await client[m]('res-1', 'stor-1');

    expect(mockFetch).toHaveBeenCalledWith(
      `http://localhost:3000/api/v1/${collection}/res-1/storages/stor-1/backups`,
      expect.objectContaining({ method: 'DELETE' }),
    );
  });

  it.each([
    ['runApplicationStorageBackup' as const, 'applications'],
    ['runDatabaseStorageBackup' as const, 'databases'],
    ['runServiceStorageBackup' as const, 'services'],
  ])('%s POSTs /%s/{uuid}/storages/{storage}/backups/run', async (m, collection) => {
    mockFetch.mockResolvedValueOnce(mockResponse({ message: 'queued' }));

    await client[m]('res-1', 'stor-1');

    expect(mockFetch).toHaveBeenCalledWith(
      `http://localhost:3000/api/v1/${collection}/res-1/storages/stor-1/backups/run`,
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('sends false and zero rather than dropping them', async () => {
    // The upstream schema defaults `enabled` to true and the retention numbers
    // to non-zero, so a request builder that strips falsy values would silently
    // turn "disabled, keep nothing locally" into "enabled, keep 7". Only
    // `undefined` may be dropped.
    mockFetch.mockResolvedValueOnce(mockResponse({ uuid: 'b1', message: 'ok' }));

    await client.setApplicationStorageBackup('res-1', 'stor-1', {
      frequency: '0 2 * * *',
      enabled: false,
      save_s3: false,
      retention_amount_locally: 0,
      s3_storage_uuid: null,
    });

    const body = JSON.parse((mockFetch.mock.calls[0][1] as { body: string }).body) as Record<
      string,
      unknown
    >;
    expect(body).toEqual({
      frequency: '0 2 * * *',
      enabled: false,
      save_s3: false,
      retention_amount_locally: 0,
      s3_storage_uuid: null,
    });
  });

  it('omits unset fields entirely rather than sending null for them', async () => {
    // Omission means "take Coolify's default"; an explicit null would mean
    // something different on `s3_storage_uuid`, the one nullable field.
    mockFetch.mockResolvedValueOnce(mockResponse({ uuid: 'b1', message: 'ok' }));

    await client.setApplicationStorageBackup('res-1', 'stor-1', { frequency: '@daily' });

    const body = JSON.parse((mockFetch.mock.calls[0][1] as { body: string }).body) as object;
    expect(body).toEqual({ frequency: '@daily' });
  });
});

describe('volume backups on a pre-4.2 instance (#305)', () => {
  it.each([
    '/applications/app-1/storages/stor-1/backups',
    '/databases/db-1/storages/stor-1/backups',
    '/services/svc-1/storages/stor-1/backups/run',
  ])('names the version requirement for %s', (path) => {
    // Found by an end-to-end smoke test against a backend behaving like 4.1.2:
    // without this the generic uuid-mismatch hint fired and told the user their
    // uuid was the wrong resource type, sending them after a problem that does
    // not exist. Same failure `/move` had.
    expect(errorHint(404, path)).toMatch(/v4\.2\+/);
  });

  it('does NOT claim v4.2 for the long-standing database dump schedules', () => {
    // `/databases/{uuid}/backups` is `database_backups`, which works on 4.0.
    // The `/storages/` segment is the whole difference.
    const hint = errorHint(404, '/databases/db-1/backups');
    expect(hint ?? '').not.toMatch(/Volume backup schedules require/);
  });

  it('mentions database_backups so the two are not confused', () => {
    expect(errorHint(404, '/applications/app-1/storages/stor-1/backups')).toContain(
      'database_backups',
    );
  });
});

describe('dashboard links (#342)', () => {
  const UI = 'https://coolify.example.com';
  const makeClient = (uiUrl?: string): CoolifyClient =>
    new CoolifyClient({ baseUrl: 'http://coolify:8080', uiUrl, accessToken: 'test-token' });

  // One project, two environments, as `GET /projects/{uuid}` returns them.
  const stubEstate = (client: CoolifyClient) => {
    const list = jest
      .spyOn(client, 'listProjects')
      .mockResolvedValue([{ id: 1, uuid: 'proj-1', name: 'p' }] as never);
    const get = jest.spyOn(client, 'getProject').mockResolvedValue({
      id: 1,
      uuid: 'proj-1',
      name: 'p',
      environments: [
        { id: 27, uuid: 'env-prod', name: 'production', created_at: '', updated_at: '' },
        { id: 28, uuid: 'env-stage', name: 'staging', created_at: '', updated_at: '' },
      ],
    } as never);
    jest.spyOn(client, 'getApplication').mockResolvedValue({ environment_id: 27 } as never);
    jest.spyOn(client, 'getDatabase').mockResolvedValue({ environment_id: 28 } as never);
    jest.spyOn(client, 'getService').mockResolvedValue({ environment_id: 27 } as never);
    jest.spyOn(client, 'getDeployment').mockResolvedValue({ application_uuid: 'app-1' } as never);
    return { list, get };
  };

  // Path shapes from coollabsio/coolify routes/web.php, unchanged v4.0.0 → v4.3.23.
  it.each([
    ['server', 'srv-1', '/server/srv-1'],
    ['project', 'proj-1', '/project/proj-1'],
    ['private_key', 'key-1', '/security/private-key/key-1'],
    ['environment', 'env-stage', '/project/proj-1/environment/env-stage'],
    ['application', 'app-1', '/project/proj-1/environment/env-prod/application/app-1'],
    ['database', 'db-1', '/project/proj-1/environment/env-stage/database/db-1'],
    ['service', 'svc-1', '/project/proj-1/environment/env-prod/service/svc-1'],
    [
      'deployment',
      'dep-1',
      '/project/proj-1/environment/env-prod/application/app-1/deployment/dep-1',
    ],
  ] as const)('%s → %s', async (resource, uuid, path) => {
    const client = makeClient(UI);
    stubEstate(client);

    expect(await client.resourceUrl(resource, uuid)).toEqual({
      url: `${UI}${path}`,
      internal: false,
    });
  });

  it('flags a link built on an internal base URL, and only that', async () => {
    expect(await makeClient().resourceUrl('server', 'srv-1')).toEqual({
      url: 'http://coolify:8080/server/srv-1',
      internal: true,
    });
    const publicBase = new CoolifyClient({
      baseUrl: 'https://coolify.example.com',
      accessToken: 'test-token',
    });
    expect((await publicBase.resourceUrl('server', 'srv-1')).internal).toBe(false);
  });

  it('keeps every other link working when one project cannot be read, and names it', async () => {
    const client = makeClient(UI);
    const { list, get } = stubEstate(client);
    list.mockResolvedValue([
      { id: 1, uuid: 'proj-1', name: 'p' },
      { id: 2, uuid: 'proj-locked', name: 'q' },
    ] as never);
    const detail = get.getMockImplementation()!;
    get.mockImplementation(async (uuid: string) => {
      if (uuid === 'proj-locked') throw new Error('HTTP 403');
      return detail(uuid);
    });

    await expect(client.resourceUrl('application', 'app-1')).resolves.toMatchObject({
      url: `${UI}/project/proj-1/environment/env-prod/application/app-1`,
    });
    jest.spyOn(client, 'getService').mockResolvedValue({ environment_id: 99 } as never);
    await expect(client.resourceUrl('service', 'svc-9')).rejects.toThrow(
      'Could not read 1 project(s): proj-locked.',
    );
  });

  it('counts a project detail with no environments list as unread', async () => {
    const client = makeClient(UI);
    const { get } = stubEstate(client);
    get.mockResolvedValue({ id: 1, uuid: 'proj-1', name: 'p' } as never);

    await expect(client.resourceUrl('application', 'app-1')).rejects.toThrow(
      'Could not read 1 project(s): proj-1.',
    );
  });

  it('says so when Coolify returns no environment for the resource', async () => {
    const client = makeClient(UI);
    stubEstate(client);
    jest.spyOn(client, 'getApplication').mockResolvedValue({} as never);

    await expect(client.resourceUrl('application', 'app-1')).rejects.toThrow(
      'Coolify did not return an environment for application app-1.',
    );
  });

  it('links a deployment by its deployment_uuid, whichever id was passed', async () => {
    const client = makeClient(UI);
    stubEstate(client);
    jest.spyOn(client, 'getDeployment').mockResolvedValue({
      uuid: 'row-7',
      deployment_uuid: 'dep-1',
      application_uuid: 'app-1',
    } as never);

    expect((await client.resourceUrl('deployment', 'row-7')).url).toBe(
      `${UI}/project/proj-1/environment/env-prod/application/app-1/deployment/dep-1`,
    );
  });

  it('builds the environment index once and reuses it', async () => {
    const client = makeClient(UI);
    const { list, get } = stubEstate(client);

    await client.resourceUrl('application', 'app-1');
    await client.resourceUrl('database', 'db-1');

    expect(list).toHaveBeenCalledTimes(1);
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('rebuilds once on a miss, then names what it could not find', async () => {
    const client = makeClient(UI);
    const { list } = stubEstate(client);
    await client.resourceUrl('application', 'app-1');
    jest.spyOn(client, 'getService').mockResolvedValue({ environment_id: 99 } as never);

    await expect(client.resourceUrl('service', 'svc-9')).rejects.toThrow(
      'Could not find the project and environment for service svc-9.',
    );
    expect(list).toHaveBeenCalledTimes(2);
  });

  it('does not keep a failed index build', async () => {
    const client = makeClient(UI);
    const { list } = stubEstate(client);
    list.mockRejectedValueOnce(new Error('HTTP 500'));

    await expect(client.resourceUrl('application', 'app-1')).rejects.toThrow('HTTP 500');
    await expect(client.resourceUrl('application', 'app-1')).resolves.toMatchObject({
      url: `${UI}/project/proj-1/environment/env-prod/application/app-1`,
    });
  });
});

describe('rollback (#442)', () => {
  const APP = 'xs0sgs4gog044s4k4c88kgsc';
  const make = (): CoolifyClient =>
    new CoolifyClient({ baseUrl: 'http://localhost:3000', accessToken: 'test-token' });
  const images = (...tags: string[]) => ({
    current: tags[0] ?? null,
    images: tags.map((tag) => ({ tag, created_at: '2026-09-30', is_current: tag === tags[0] })),
  });

  it('refuses a name before any request', async () => {
    const client = make();
    const list = jest.spyOn(client, 'listRollbackImages');
    await expect(client.rollbackApplication('shop-frontend', 'abc123')).rejects.toThrow(
      '"shop-frontend" reads as a tag or name',
    );
    expect(list).not.toHaveBeenCalled();
  });

  it('refuses a tag that is not a rollback image, naming the ones that are', async () => {
    const client = make();
    jest.spyOn(client, 'listRollbackImages').mockResolvedValue(images('aaa111', 'bbb222'));
    const post = jest.spyOn(client as unknown as { request: () => Promise<unknown> }, 'request');

    await expect(client.rollbackApplication(APP, 'zzz999')).rejects.toThrow(
      '"zzz999" is not a rollback image for this application. Available: aaa111, bbb222.',
    );
    expect(post).not.toHaveBeenCalled();
  });

  it('does not block on an empty list, which means Coolify could not look', async () => {
    const client = make();
    jest.spyOn(client, 'listRollbackImages').mockResolvedValue(images());
    const post = jest
      .spyOn(client as unknown as { request: (...a: unknown[]) => Promise<unknown> }, 'request')
      .mockResolvedValue({ message: 'Rollback deployment queued.', deployment_uuid: 'dep-9' });

    const result = await client.rollbackApplication(APP, 'abc123');

    expect(post).toHaveBeenCalledWith(`/applications/${APP}/rollback`, {
      method: 'POST',
      body: JSON.stringify({ commit: 'abc123' }),
    });
    expect(result).toEqual({
      message: 'Rollback deployment queued.',
      deployments: [
        { message: 'Rollback deployment queued.', resource_uuid: APP, deployment_uuid: 'dep-9' },
      ],
    });
  });

  it('passes a skipped rollback through with no deployment to follow', async () => {
    const client = make();
    jest.spyOn(client, 'listRollbackImages').mockResolvedValue(images('abc123'));
    jest
      .spyOn(client as unknown as { request: (...a: unknown[]) => Promise<unknown> }, 'request')
      .mockResolvedValue({ message: 'Deployment already queued.' });

    expect((await client.rollbackApplication(APP, 'abc123')).deployments).toEqual([
      { message: 'Deployment already queued.', resource_uuid: APP },
    ]);
  });

  it('lets a failed images check through as unknown, but not a 404', async () => {
    const client = make();
    const post = jest
      .spyOn(client as unknown as { request: (...a: unknown[]) => Promise<unknown> }, 'request')
      .mockResolvedValue({ message: 'Rollback deployment queued.', deployment_uuid: 'dep-9' });
    const list = jest
      .spyOn(client, 'listRollbackImages')
      .mockRejectedValueOnce(new CoolifyApiError('HTTP 500', 500));

    await expect(client.rollbackApplication(APP, 'abc123')).resolves.toMatchObject({
      deployments: [{ deployment_uuid: 'dep-9' }],
    });

    list.mockRejectedValueOnce(new CoolifyApiError('Not found.', 404));
    post.mockClear();
    await expect(client.rollbackApplication(APP, 'abc123')).rejects.toThrow('Not found.');
    expect(post).not.toHaveBeenCalled();
  });

  it('treats a response with no images field as unknown', async () => {
    const client = make();
    jest.spyOn(client, 'listRollbackImages').mockResolvedValue({ current: null } as never);
    jest
      .spyOn(client as unknown as { request: (...a: unknown[]) => Promise<unknown> }, 'request')
      .mockResolvedValue({ message: 'ok' });

    await expect(client.rollbackApplication(APP, 'abc123')).resolves.toBeDefined();
  });

  it('GETs the images route and caps the list at 20, counting the rest', async () => {
    const client = make();
    const many = Array.from({ length: 23 }, (_, i) => ({ tag: `t${i}` }));
    const originalFetch = global.fetch;
    const fetchMock = jest.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ current: 't0', images: many }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );
    global.fetch = fetchMock;
    try {
      const result = await client.listRollbackImages(APP);

      expect(String(fetchMock.mock.calls[0][0])).toBe(
        `http://localhost:3000/api/v1/applications/${APP}/rollback-images`,
      );
      expect(result.images).toHaveLength(20);
      expect(result.omitted).toBe(3);
    } finally {
      global.fetch = originalFetch;
    }
  });

  it('explains a 404 on the rollback routes as needing Coolify 4.3', () => {
    expect(errorHint(404, `/applications/${APP}/rollback`)).toMatch(/v4\.3/);
    expect(errorHint(404, `/applications/${APP}/rollback-images`)).toMatch(/v4\.3/);
  });
});
