const normalized = value =>
  String(value ?? '')
    .normalize('NFKC')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
const tag = (subject, value) => JSON.stringify([subject, value]);

export function gradePercent({ score, total }) {
  if (score == null || (typeof score === 'string' && !score.trim()) || total == null) return null;
  const value = Number(score);
  const maximum = Number(total);
  if (!Number.isFinite(value) || !Number.isFinite(maximum) || maximum <= 0 || value < 0 || value > maximum) return null;
  return Math.round((value / maximum) * 1000) / 10;
}

export function gradeComparisons(rows) {
  const groups = new Map();
  const topics = new Map();
  const matches = new Map();
  const dated = rows.filter(row => typeof row.date === 'string' && /^\d{4}-\d\d-\d\d$/.test(row.date)).sort((a, b) => a.date.localeCompare(b.date));
  for (let i = 0; i < dated.length;) {
    // With date-only records there is no reliable order within one day.
    let end = i + 1;
    while (dated[end]?.date === dated[i].date) end++;
    const groupUpdates = new Map();
    const topicUpdates = new Map();
    const record = (updates, key, row) => updates.set(key, updates.has(key) ? null : row);
    for (const row of dated.slice(i, end)) {
      const subject = normalized(row.subject);
      if (!subject || gradePercent(row) === null) continue;
      const group = normalized(row.comparisonGroup);
      const topic = normalized(row.topic);
      const groupKey = tag(subject, group);
      const topicKey = tag(subject, topic);
      const comparison = group && groups.get(groupKey);
      const context = topic && topics.get(topicKey);
      if (comparison) {
        const delta = Math.round((gradePercent(row) - gradePercent(comparison)) * 10) / 10;
        matches.set(row, { type: 'group', previous: comparison, delta });
      } else if (context) matches.set(row, { type: 'topic', previous: context });
      if (group) record(groupUpdates, groupKey, row);
      if (topic) record(topicUpdates, topicKey, row);
    }
    // If two attempts on the most recent matching date are tied, don't choose one arbitrarily.
    for (const [key, row] of groupUpdates) groups.set(key, row);
    for (const [key, row] of topicUpdates) topics.set(key, row);
    i = end;
  }
  return matches;
}
