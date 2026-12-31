import { describe, expect, it } from 'vitest';

import { buildSystemConfigUpdateBody } from '../components/systemConfigUpdate';

describe('系统设置保存请求体（#137）', () => {
  it('metadata 必带 name 与 uid（后端 KubuddyMetadata.name required）', () => {
    const body = buildSystemConfigUpdateBody({
      data: { title: 'KuBuddy' },
      metadata: { name: 'ConfigBranding', uid: '00000000700', createTime: 'x' },
      name: 'ConfigBranding',
      spec: {
        inject: false,
        targetType: 'cn.kubuddy.systemconfig.config.ConfigBranding',
      },
      uid: '00000000700',
    });
    expect(body.metadata.uid).toBe('00000000700');
    expect(body.metadata.name).toBe('ConfigBranding');
    expect(body.metadata.createTime).toBe('x');
    expect(body.spec.data).toEqual({ title: 'KuBuddy' });
    expect(body.spec.targetType).toBe(
      'cn.kubuddy.systemconfig.config.ConfigBranding',
    );
  });

  it('响应缺 metadata.name 时回退到 props.name，避免 400', () => {
    const body = buildSystemConfigUpdateBody({
      data: {},
      metadata: { uid: '00000000700' },
      name: 'ConfigBranding',
      spec: {},
      uid: '00000000700',
    });
    expect(body.metadata).toEqual({
      uid: '00000000700',
      name: 'ConfigBranding',
    });
  });
});
