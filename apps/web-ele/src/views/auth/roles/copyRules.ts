import type { AuthorityNode, AuthorityRule } from '#/api/core/auth';

export type Scope = 'cluster' | 'kubuddy' | 'namespace';
export function authorityOptions(catalog: AuthorityNode[], scope: Scope) {
  const options: AuthorityRule[] = [];
  function visit(nodes: AuthorityNode[]) {
    for (const node of nodes) {
      if (
        node.resource &&
        node.apiGroup !== undefined &&
        node.scopeType !== undefined &&
        node.scopeType !== scope
      )
        continue;
      if (
        node.resource &&
        node.apiGroup !== undefined &&
        node.apiGroup !== '*' &&
        node.resource !== '*' &&
        node.verbs?.length
      ) {
        options.push({
          apiGroup: node.apiGroup,
          resource: node.resource,
          verbs: node.verbs.filter((x) => x !== '*'),
        });
      }
      if (node.children) visit(node.children);
    }
  }
  visit(catalog);
  return options;
}

export function ruleLabel(x: AuthorityRule) {
  return `${x.apiGroup || 'api'}/${x.resource}`;
}
export function copyRules(
  source: AuthorityRule[],
  same: boolean,
  options: AuthorityRule[],
  choices: Record<number, string>,
) {
  const results: AuthorityRule[] = [];
  const skipped: string[] = [];
  const changes = source.map((rule, i) => {
    const dest = same ? rule : options.find((x) => ruleLabel(x) === choices[i]);
    const verbs = rule.verbs.filter((x) => dest?.verbs.includes(x));
    const dropped = rule.verbs.filter((x) => !verbs.includes(x));
    if (dropped.length > 0)
      skipped.push(`${ruleLabel(rule)} · ${dropped.join(', ')}`);
    if (dest && verbs.length > 0) {
      const prev = results.find(
        (x) => x.resource === dest.resource && x.apiGroup === dest.apiGroup,
      );
      if (prev) prev.verbs = [...new Set([...prev.verbs, ...verbs])];
      else
        results.push({
          apiGroup: dest.apiGroup,
          resource: dest.resource,
          verbs: [...verbs],
        });
    }
    return { name: ruleLabel(rule), verbs: rule.verbs, kept: verbs, dropped };
  });
  return { changes, results, skipped };
}
