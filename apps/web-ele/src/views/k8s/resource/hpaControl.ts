export function metricTarget(object: any, index: number) {
  const spec = object.spec;
  if (index === -1 && object.apiVersion === 'autoscaling/v1')
    return { field: 'targetCPUUtilizationPercentage', node: spec, unit: '%' };
  const metric = spec.metrics?.[index];
  const key = String(metric?.type || '');
  const source = metric?.[key.charAt(0).toLowerCase() + key.slice(1)];
  const node = source?.target ?? source;
  const field = [
    'averageUtilization',
    'averageValue',
    'value',
    'targetAverageUtilization',
    'targetAverageValue',
    'targetValue',
  ].find((k) => node?.[k] !== undefined);
  return field
    ? {
        field,
        node,
        unit: field.toLowerCase().includes('utilization') ? '%' : '',
      }
    : undefined;
}
export function hpaPatch(
  object: any,
  range: { max: number; min: number },
  metric?: { index: number; value: string },
) {
  const { uid, resourceVersion } = object.metadata ?? {};
  if (!uid || !resourceVersion) throw new Error('请重新读取 HPA 版本');
  if (
    !Number.isInteger(range.min) ||
    !Number.isInteger(range.max) ||
    range.min < 0 ||
    range.max < 1 ||
    range.max < range.min
  )
    throw new Error('副本数范围无效');
  const spec: Record<string, any> = {
    minReplicas: range.min,
    maxReplicas: range.max,
  };
  if (metric) {
    // Vue proxies cannot be structured-cloned. Serialize as the JSON sent over the wire.
    const jsonSnapshot = JSON.stringify(object);
    const clone = JSON.parse(jsonSnapshot);
    const value = metric.value.trim();
    const target = metricTarget(clone, metric.index);
    if (!target || !value) throw new Error('请选择有效指标并填写目标');
    if (
      target.unit &&
      (!/^\d+$/.test(value) ||
        Number(value) < 1 ||
        Number(value) > 2_147_483_647)
    )
      throw new Error('利用率应为正整数');
    if (
      !target.unit &&
      // cspell:words numkMGTPE KMGTPE
      (!/^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+|[numkMGTPE]|[KMGTPE]i)?$/.test(
        value,
      ) ||
        !/[1-9]/.test(value.split(/[Ee]/, 1)[0] ?? ''))
    )
      throw new Error('请填写 Kubernetes 数量值，例如 500m 或 1Gi');
    target.node[target.field] = target.unit ? Number(value) : value;
    if (metric.index === -1)
      spec.targetCPUUtilizationPercentage =
        clone.spec.targetCPUUtilizationPercentage;
    else spec.metrics = clone.spec.metrics;
  }
  return { metadata: { uid, resourceVersion }, spec };
}
export function hpaAdvice(raw: any) {
  const hints: string[] = [];
  const status = raw?.status ?? {};
  if (!raw?.spec?.scaleTargetRef?.name)
    hints.push('缺少伸缩目标，请核对 scaleTargetRef。');
  if (
    status.observedGeneration &&
    status.observedGeneration < raw.metadata?.generation
  )
    hints.push('控制器尚未观察到最新配置。');
  for (const c of status.conditions ?? []) {
    if (c.type === 'ScalingActive' && c.status !== 'True')
      hints.push('未在进行指标计算。请检查指标 API 和容器资源请求。');
    if (c.type === 'AbleToScale' && c.status !== 'True')
      hints.push('目标不能伸缩，请检查资源名称、API 版本和 scale 子资源。');
    if (c.type === 'ScalingLimited' && c.status === 'True')
      hints.push(
        c.reason === 'TooFewReplicas'
          ? '已触及最小副本数。'
          : '已触及伸缩限制，请检查副本上限或行为策略。',
      );
  }
  if (
    !status.currentMetrics?.length &&
    (status.currentCPUUtilizationPercentage === null ||
      status.currentCPUUtilizationPercentage === undefined)
  )
    hints.push('暂无当前指标，等待采集或检查 metrics-server 与指标适配器。');
  return hints;
}
