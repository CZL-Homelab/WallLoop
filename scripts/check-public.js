// Scan what will actually be committed. Do not print matching content.
import { execFileSync } from 'node:child_process';
import { extname } from 'node:path';

function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 4_000_000 });
}

const patterns = new Map([
  ['local artifact', /(^|\/)(?:\.env\b|local|private|profiles?|test-results|node_modules)(?:$|[/.])|\.local\.|\.(?:pem|key|pfx|crt|har|log|zip|crx|sqlite|webm)$/i],
  ['private IPv4', /\b(?:10\.\d{1,3}|192\.168|172\.(?:1[6-9]|2\d|3[01])|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7]))\.\d{1,3}\.\d{1,3}\b/],
  ['private domain', /\bhttps?:\/\/[^\s/]+?\.(?:lan|internal|local|home\.arpa)\b/i],
  ['local path', /(?:\b[a-z]:[\\/]|\bfile:\/\/\/[a-z]:|\/(?:Users|home)\/[^/]+\/)/i],
  ['email', /\b[\w.+-]+@(?!users\.noreply\.github\.com\b|example\.(?:com|net|org)\b)[\w.-]+\.[a-z]{2,}\b/i],
  ['secret', /-----BEGIN (?:[\w]+ )*PRIVATE KEY-----|\b(?:gh[pousr]_|github_pat_|glsa_|glc_|sk-)[\w-]{16,}|authorization:\s*(?:bearer|basic)\s+\S+/i],
  ['shared chat', /chatgpt\.com\/share\/[a-f\d-]{8,}/i],
]);

function flag(path, reason, number) {
  console.error('Review ' + reason + ' in ' + path + (number ? ' at line ' + number : ''));
  process.exitCode = 1;
}

const files = git('ls-files', '--cached', '-z').split('\0').filter(Boolean);
for (const path of files) {
  if (patterns.get('local artifact').test(path)) flag(path, 'local artifact');
  if (extname(path) === '.png' && (/^extension\/icons\/(16|32|48|128)\.png$/.test(path)
    || /^docs\/(playlist|player)(-zh-CN)?\.png$/.test(path))) continue;
  const content = git('show', ':' + path);
  if (content.includes('\0')) flag(path, 'binary');
  content.split(/\r?\n/).forEach((line, i) => {
    for (const [reason, regex] of patterns) {
      if (reason !== 'local artifact' && regex.test(line)) flag(path, reason, i + 1);
    }
  });
}

if (!process.exitCode) console.log('Checked ' + files.length + ' indexed files for private data patterns.');
