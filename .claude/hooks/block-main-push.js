// PreToolUse hook: deny any `git push` whose destination is main or master.
// Reads the tool call as JSON on stdin and answers with a permission decision.
const { execSync } = require('node:child_process');

const PROTECTED = new Set(['main', 'master']);

function currentBranch(cwd) {
  try {
    return execSync('git rev-parse --abbrev-ref HEAD', { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
}

function tokenize(segment) {
  return (segment.match(/"[^"]*"|'[^']*'|\S+/g) || []).map(t => t.replace(/^["']|["']$/g, ''));
}

// Returns a reason string when the segment pushes to a protected branch.
function check(segment, cwd) {
  const tokens = tokenize(segment);
  const git = tokens.findIndex(t => /(^|[\\/])git(\.exe)?$/.test(t));
  if (git === -1) return null;

  let dir = cwd;
  let i = git + 1;
  for (; i < tokens.length; i++) {
    if (tokens[i] === '-C' && tokens[i + 1]) { dir = tokens[++i]; continue; }
    if (tokens[i] === '-c' && tokens[i + 1]) { i++; continue; }
    if (tokens[i].startsWith('-')) continue;
    break;
  }
  if (tokens[i] !== 'push') return null;

  const args = tokens.slice(i + 1);
  if (args.some(a => a === '--all' || a === '--mirror')) return 'it pushes every branch';

  const positional = args.filter(a => !a.startsWith('-'));
  const refspecs = positional.slice(1);
  const branch = currentBranch(dir);

  if (refspecs.length === 0) {
    return PROTECTED.has(branch) ? `the current branch is ${branch}` : null;
  }
  for (const spec of refspecs) {
    let dst = spec.replace(/^\+/, '');
    if (dst.includes(':')) dst = dst.slice(dst.lastIndexOf(':') + 1);
    dst = dst.replace(/^refs\/heads\//, '');
    if (dst === 'HEAD' || dst === '@') dst = branch;
    if (PROTECTED.has(dst)) return `it targets ${dst}`;
  }
  return null;
}

let raw = '';
process.stdin.on('data', chunk => { raw += chunk; });
process.stdin.on('end', () => {
  let input;
  try { input = JSON.parse(raw); } catch { process.exit(0); }
  const command = input?.tool_input?.command;
  if (typeof command !== 'string' || !/\bpush\b/.test(command)) process.exit(0);

  const cwd = input.cwd || process.cwd();
  // Quoted text (commit messages, echo strings) is not a command, so drop it
  // before splitting. Branch names and remotes are never quoted with spaces.
  const unquoted = command.replace(/"(?:[^"\\]|\\.)*"|'[^']*'/g, m => (/\s/.test(m) ? '""' : m));
  for (const segment of unquoted.split(/&&|\|\||;|\||\n/)) {
    const reason = check(segment, cwd);
    if (reason) {
      process.stdout.write(JSON.stringify({
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: 'deny',
          permissionDecisionReason: `Blocked git push because ${reason}. Push a feature branch and open a pull request instead.`,
        },
      }));
      process.exit(0);
    }
  }
  process.exit(0);
});
