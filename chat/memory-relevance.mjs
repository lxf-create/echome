import {readFileSync} from 'node:fs';

export function loadMemorySubjects(path = new URL('./memory-subjects.json', import.meta.url)) {
  const profiles = JSON.parse(readFileSync(path, 'utf8'));
  if (!Array.isArray(profiles)) throw Error('Invalid memory subject configuration');
  return profiles.map(({id, aliases, corroboration, conflicts}) => {
    if (typeof id !== 'string' || !id || !Array.isArray(aliases) || !aliases.length ||
        !aliases.every(alias => typeof alias === 'string' && alias.trim()))
      throw Error('Invalid memory subject');
    return {id, aliases, corroboration:corroboration ? new RegExp(corroboration,'u') : null,
      opposite:conflicts ? new RegExp(conflicts,'u') : null};
  });
}

const subjects = loadMemorySubjects();

const normalize = text => text.normalize('NFKC').toLowerCase()
  .replace(/[\s\p{P}\p{S}]/gu, '');
const mentions = (text, name) => new RegExp(
  '(?<![\\p{Script=Latin}\\d])' + name.normalize('NFKC').replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![\\p{Script=Latin}\\d])', 'u',
).test(text.normalize('NFKC'));

export function selectMemories(query, candidates, bound, profiles = subjects) {
  const matching = profiles.filter(subject =>
    subject.aliases.some(alias => mentions(query, alias)) && !subject.opposite?.test(query));
  // An alias shared by several subjects needs additional evidence in the question.
  const profile = matching.length === 1 ? matching[0] : undefined;
  const direct = [], background = [];
  for (const row of candidates) {
    if (!profile || typeof row?.id !== 'string' || !row.id ||
        typeof row.content !== 'string' || !normalize(row.content) ||
        row.test_only || row.content.startsWith('聊天工作台第二阶段连通测试')) continue;
    const entity = row.entity_id;
    if (entity && entity !== profile.id) continue;
    if (profile.opposite?.test(row.content)) continue;
    if (entity === profile.id || (Array.isArray(row.topic_ids) && row.topic_ids.includes(profile.id)) ||
        (profile.aliases.some(alias => mentions(row.content, alias)) && profile.corroboration?.test(row.content)))
      direct.push({...row, relevance:'direct'});
    else if (Array.isArray(row.related_entity_ids) && row.related_entity_ids.includes(profile.id))
      background.push({...row, relevance:'background'});
  }
  const seenIds = new Set(), seenContent = new Set();
  const unique = rows => rows.filter(row => {
    const key = normalize(row.content);
    if (seenIds.has(row.id) || seenContent.has(key)) return false;
    seenIds.add(row.id);
    seenContent.add(key);
    return true;
  });
  // Keep the upstream order within each tier. The mature budget helper adds
  // its per-record overhead and truncates text at the existing limits.
  const matched = unique(direct);
  const context = unique(background).slice(0, 1);
  const sources = new Map([...matched, ...context].map(row => [row.id, row.source]));
  const injected = bound(matched, context).map(row => ({
    ...row,
    source:sources.get(row.id),
  }));
  return {
    injected,
    counts:{
      retrieved:candidates.length,
      direct:matched.length,
      background:context.length,
      excluded:candidates.length - matched.length - context.length,
      injected:injected.length,
    },
  };
}
