/**
 * 从 kubeconfig 的 cluster/user 条目构造集群导入的 importSecretInfo（JSON 字符串）。
 *
 * 后端 KubeConfig 支持 CA + 客户端证书/私钥 与 token 两种凭据组合：
 *   - kubeadm 生成的 admin.conf 使用 client-certificate-data / client-key-data；
 *   - ServiceAccount 或其它 token 型 kubeconfig 只带 users[].user.token（无证书）。
 * 因此必须把 token 一并透传，否则仅含 token 的 kubeconfig 会以空凭据提交并导入失败。
 */
export function buildKubeconfigImportSecret(
  clusterEntry: any,
  userEntry: any,
): string {
  const cluster = clusterEntry?.cluster ?? {};
  const user = userEntry?.user ?? {};
  return JSON.stringify({
    certificateAuthorityData: cluster['certificate-authority-data'] ?? '',
    clientCertificateData: user['client-certificate-data'] ?? '',
    clientKeyData: user['client-key-data'] ?? '',
    token: user.token ?? '',
  });
}
