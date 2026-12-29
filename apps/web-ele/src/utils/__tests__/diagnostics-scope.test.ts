import { describe, expect, it } from 'vitest';

import { findingActionText } from '../diagnostics-finding';
import { IMPORT_STATUS_TEXT } from '../diagnostics-format';

describe('健康诊断中的连接同步范围', () => {
  it('将仅实时访问与导入失败区分开', () => {
    expect(IMPORT_STATUS_TEXT.live).toBe('仅实时访问');
    expect(IMPORT_STATUS_TEXT.failed).toBe('导入失败');
  });
  it('问题列表标明操作只重试异常任务', () => {
    expect(
      findingActionText({ action: { kind: 'cluster-sync-restart' } }),
    ).toBe('重试异常任务');
    expect(findingActionText({ action: { kind: 'cluster-ping' } })).toBe(
      '检测连通性',
    );
  });
});
