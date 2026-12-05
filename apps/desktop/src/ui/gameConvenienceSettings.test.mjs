import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const app = await readFile(new URL('../App.tsx', import.meta.url), 'utf8');
const appSettings = await readFile(new URL('./OtherViews.tsx', import.meta.url), 'utf8');

test('game conveniences are a Your game card and unlock launcher-only runs when enabled', () => {
  assert.match(app, /view === 'game'[\s\S]*?<GameConvenienceSettings onSkillIssueChange=\{setSkillIssueModeEnabled\} onReadyChange=\{setGameConveniencesReady\} \/>/u);
  assert.match(app, /enabledCount === 0 && !skillIssueModeEnabled/u);
  assert.doesNotMatch(appSettings, /GameConvenienceSettings/u);
});

test('Skill Issue Mode is local, persisted, sent separately from config, and visibly explains the override', async () => {
  const settings = await readFile(new URL('./GameConvenienceSettings.tsx', import.meta.url), 'utf8');
  const main = await readFile(new URL('../../electron/main.ts', import.meta.url), 'utf8');
  const api = await readFile(new URL('../api.ts', import.meta.url), 'utf8');
  assert.match(settings, /skillIssueMode\(\)/u);
  assert.match(settings, /setSkillIssueMode\(next\)/u);
  assert.match(settings, /skillIssueOverrideNote/u);
  assert.match(main, /game-conveniences:set-skill-issue-mode/u);
  assert.match(api, /localGameplay: \{ skillIssueMode \}/u);
  assert.doesNotMatch(api, /skillIssueMode:\s*config\./u);
});

test('the game card has no free-cursor switch or shortcut field any more, and the launcher-only run needs Skill Issue Mode', async () => {
  const settings = await readFile(new URL('./GameConvenienceSettings.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(settings, /[Cc]ursor|captureShortcut|onEnabledChange|shortcutKey/u);
  assert.doesNotMatch(app, /[Ff]reeCursor/u);
  assert.match(settings, /onSkillIssueChange/u);
});
