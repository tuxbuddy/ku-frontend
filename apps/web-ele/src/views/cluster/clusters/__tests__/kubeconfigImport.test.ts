import { describe, expect, it } from 'vitest';

import { buildKubeconfigImportSecret } from '../components/kubeconfigImport';

describe('kubeconfig 集群导入凭据（#136）', () => {
  it('token 型 kubeconfig：透传 users[].user.token，不丢认证字段', () => {
    const secret = JSON.parse(
      buildKubeconfigImportSecret(
        {
          cluster: {
            server: 'https://x:6443',
            'certificate-authority-data': 'Q0E=',
          },
        },
        { user: { token: 'sa-token-abc' } },
      ),
    );
    expect(secret.certificateAuthorityData).toBe('Q0E=');
    expect(secret.token).toBe('sa-token-abc');
    expect(secret.clientCertificateData).toBe('');
    expect(secret.clientKeyData).toBe('');
  });

  it('证书型 kubeconfig：CA 与客户端证书/私钥保持原样，token 为空串', () => {
    const secret = JSON.parse(
      buildKubeconfigImportSecret(
        { cluster: { 'certificate-authority-data': 'Q0E=' } },
        {
          user: {
            'client-certificate-data': 'Q0VSVA==',
            'client-key-data': 'S0VZ',
          },
        },
      ),
    );
    expect(secret).toEqual({
      certificateAuthorityData: 'Q0E=',
      clientCertificateData: 'Q0VSVA==',
      clientKeyData: 'S0VZ',
      token: '',
    });
  });
});
