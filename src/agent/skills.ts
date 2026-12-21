// Skills: the written knowledge an agent plays with.
//
// A skill is a folder under skills/ holding a SKILL.md. An agent's config lists the skills it
// uses; their text becomes part of its instructions. A skill that does not exist yet is skipped
// and reported, so an agent still runs while the skills are being written.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export interface LoadedSkills {
  /** The skills' text, ready to add to the instructions. Empty when none were found. */
  text: string;
  loaded: string[];
  missing: string[];
}

/** Drops a leading YAML front-matter block, which describes the skill to tools and is not for the model. */
function body(markdown: string): string {
  const m = /^---\r?\n[\s\S]*?\r?\n---\r?\n/.exec(markdown);
  return (m ? markdown.slice(m[0].length) : markdown).trim();
}

export function loadSkills(names: string[], dir = 'skills'): LoadedSkills {
  const loaded: string[] = [], missing: string[] = [], parts: string[] = [];
  for (const name of names) {
    // A skill name is a folder name, never a path.
    const file = /^[a-z0-9][a-z0-9-]*$/.test(name) ? join(dir, name, 'SKILL.md') : '';
    if (!file || !existsSync(file)) { missing.push(name); continue; }
    const text = body(readFileSync(file, 'utf8'));
    if (!text) { missing.push(name); continue; }
    loaded.push(name);
    parts.push('<skill name="' + name + '">\n' + text + '\n</skill>');
  }
  return { text: parts.join('\n\n'), loaded, missing };
}
