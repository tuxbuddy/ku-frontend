/**
 * 构造 PUT /api/config.kubuddy.cn/v4/system-config/{uid} 的请求体。
 *
 * 后端绑定结构里 metadata 是 KubuddyMetadata，其中 name 带 required 校验；
 * 只传 uid 会被 BindValidate 拒绝成 400 Failed to read request（尚未进入业务层，
 * 业务层实际只校验 metadata.uid 与路径一致）。因此保存时必须带上配置名。
 */
export function buildSystemConfigUpdateBody(opts: {
  data: Record<string, any>;
  metadata?: Record<string, any>;
  name?: string;
  spec?: Record<string, any>;
  uid: string;
}): { metadata: Record<string, any>; spec: Record<string, any> } {
  const metadata: Record<string, any> = {
    ...opts.metadata,
    uid: opts.uid,
    name: opts.metadata?.name || opts.name || '',
  };
  return {
    metadata,
    spec: { ...opts.spec, data: opts.data },
  };
}
