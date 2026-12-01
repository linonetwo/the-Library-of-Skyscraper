import { readFile } from 'node:fs/promises';
import { collectPractice } from './authority.mjs';
import { scorePractice } from './score.mjs';
import { examples } from './examples.mjs';

const fixture = JSON.parse(await readFile(new URL('./fixture-101.json', import.meta.url), 'utf8'));
const [command, input, label] = process.argv.slice(2);

try {
  if (command === 'synthetic' && input && !label) {
    const { manifest, transcript } = JSON.parse(await readFile(input, 'utf8'));
    if (manifest?.evidenceClass !== 'synthetic' || transcript?.evidenceClass !== 'synthetic')
      throw new Error('File input is only accepted as synthetic practice evidence');
    console.log(JSON.stringify(scorePractice(manifest, transcript), null, 2));
  } else if (command === 'collect' && input) {
    const example = Object.hasOwn(examples, input);
    const project = example ? examples[input] : JSON.parse(await readFile(input, 'utf8'));
    const authorityUrl = process.env.ARENA_CODE_AUTHORITY_URL;
    if (!authorityUrl) throw new Error('Set ARENA_CODE_AUTHORITY_URL to your trusted local authority');
    const result = await collectPractice({ authorityUrl, manifest: fixture, project,
      participantLabel: label ?? (example ? `hand-authored ${input}; no model` : 'local project') });
    console.log(JSON.stringify(result));
  } else {
    throw new Error('Usage: practice.mjs synthetic <evidence.json> | collect <starter|reference|project.json> [participant label]');
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
