import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { winControl } from './audio.js';
import { mediaService } from './media.js';

const REPO_SLUG = 'aayushhdhande/Unified-Control-System';
const REPO_URL = `https://github.com/${REPO_SLUG}`;

function findGitExe() {
  const candidates = [
    'git',
    'C:\\Program Files\\Git\\cmd\\git.exe',
    'C:\\Program Files\\Git\\bin\\git.exe',
  ];
  for (const c of candidates) {
    if (c === 'git' || fs.existsSync(c)) return c;
  }
  return 'git';
}

export function isValidBranch(branch) {
  return typeof branch === 'string' && /^[a-zA-Z0-9._/-]{1,80}$/.test(branch) && !branch.includes('..');
}

export function parseCommitLines(raw) {
  return String(raw || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const idx = line.indexOf('|');
      if (idx < 0) return { sha: line.slice(0, 7), subject: line };
      return {
        sha: line.slice(0, idx).trim(),
        subject: line.slice(idx + 1).trim(),
      };
    });
}

export function classifyChangedFiles(files) {
  const list = Array.isArray(files) ? files.map((f) => String(f).replace(/\\/g, '/').trim()).filter(Boolean) : [];
  const depsChanged = list.some((f) => f === 'package.json' || f === 'package-lock.json');
  const nativeChanged = list.some((f) => f.startsWith('server/native/') && !f.endsWith('.exe'));
  const webChanged = list.some(
    (f) =>
      f.startsWith('src/') ||
      f.startsWith('public/') ||
      f === 'index.html' ||
      f === 'vite.config.ts' ||
      f === 'tsconfig.json' ||
      f === 'package.json'
  );
  const serverChanged = list.some((f) => f.startsWith('server/') && !f.startsWith('server/native/')) || depsChanged;
  const launcherChanged = list.some((f) => f.startsWith('desktop-launcher/') || f === 'UnifiedControlSystem.exe');
  const exeChanged = list.some((f) => f === 'UnifiedControlSystem.exe');
  return {
    depsChanged,
    nativeChanged,
    webChanged,
    serverChanged,
    launcherChanged,
    exeChanged,
  };
}

function runCmd(file, args, { cwd = process.cwd(), timeout = 20_000, shell = false } = {}) {
  return new Promise((resolve) => {
    execFile(
      file,
      args,
      { cwd, timeout, windowsHide: true, shell, maxBuffer: 4 * 1024 * 1024 },
      (err, stdout, stderr) => {
        resolve({
          ok: !err,
          code: err?.code ?? 0,
          stdout: String(stdout || '').trim(),
          stderr: String(stderr || '').trim(),
          error: err ? (String(stderr || '').trim() || err.message) : '',
        });
      }
    );
  });
}

async function checkViaGitHubApi(localCommit = '') {
  try {
    const res = await fetch(`https://api.github.com/repos/${REPO_SLUG}/commits/main`, {
      headers: { 'User-Agent': 'UCS-Updater', Accept: 'application/vnd.github+json' },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      return { ok: false, error: `GitHub API returned HTTP ${res.status}.` };
    }
    const data = await res.json();
    const remoteSha = String(data?.sha || '').slice(0, 7);
    const subject = String(data?.commit?.message || '').split(/\r?\n/)[0].trim();
    const different = Boolean(localCommit && remoteSha && localCommit !== remoteSha);
    return {
      ok: true,
      mode: 'github-api',
      branch: 'main',
      localCommit: localCommit || 'unknown',
      remoteCommit: remoteSha,
      behindCount: different ? 1 : 0,
      updatesAvailable: different,
      commits: remoteSha ? [{ sha: remoteSha, subject: subject || 'Latest commit on main' }] : [],
      dirtyFiles: [],
      canPull: false,
      repoUrl: REPO_URL,
      message: different
        ? 'A newer commit exists on GitHub. Open the repo to download or run git pull.'
        : 'Connected to GitHub. Git is not available for automatic pull in this folder.',
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Could not reach GitHub.' };
  }
}

function readPackageVersion() {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'package.json'), 'utf8'));
    return String(pkg.version || '2.0.0');
  } catch {
    return '2.0.0';
  }
}

class UpdaterService {
  constructor() {
    this.updating = false;
  }

  async checkForUpdates() {
    const cwd = process.cwd();
    const version = readPackageVersion();
    const hasGitDir = fs.existsSync(path.join(cwd, '.git'));
    if (!hasGitDir) {
      const apiRes = await checkViaGitHubApi('');
      return { ...apiRes, version };
    }

    const git = findGitExe();
    const branchRes = await runCmd(git, ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd, timeout: 5000 });
    if (!branchRes.ok) {
      const apiRes = await checkViaGitHubApi('');
      return { ...apiRes, version };
    }

    const branch = branchRes.stdout === 'HEAD' || !isValidBranch(branchRes.stdout) ? 'main' : branchRes.stdout;
    const localRes = await runCmd(git, ['rev-parse', '--short', 'HEAD'], { cwd, timeout: 5000 });
    const localCommit = localRes.ok ? localRes.stdout : '';

    const fetchRes = await runCmd(git, ['fetch', '--quiet', 'origin', branch], { cwd, timeout: 20_000 });
    if (!fetchRes.ok) {
      return {
        ok: false,
        mode: 'git',
        version,
        branch,
        localCommit,
        repoUrl: REPO_URL,
        error: fetchRes.error || 'Could not fetch updates from origin.',
      };
    }

    const remoteRef = `origin/${branch}`;
    const [remoteRes, countRes, logRes, statusRes] = await Promise.all([
      runCmd(git, ['rev-parse', '--short', remoteRef], { cwd, timeout: 5000 }),
      runCmd(git, ['rev-list', '--count', `HEAD..${remoteRef}`], { cwd, timeout: 5000 }),
      runCmd(git, ['log', '--format=%h|%s', '-n', '10', `HEAD..${remoteRef}`], { cwd, timeout: 5000 }),
      runCmd(git, ['status', '--porcelain'], { cwd, timeout: 5000 }),
    ]);

    const remoteCommit = remoteRes.ok ? remoteRes.stdout : localCommit;
    const behindCount = countRes.ok ? Math.max(0, Number.parseInt(countRes.stdout, 10) || 0) : 0;
    const commits = logRes.ok ? parseCommitLines(logRes.stdout) : [];
    const dirtyFiles = statusRes.ok
      ? statusRes.stdout
          .split(/\r?\n/)
          .map((l) => l.replace(/^[MADRCU?!]{1,2}\s+/, '').trim())
          .filter(Boolean)
      : [];

    const updatesAvailable = behindCount > 0;
    return {
      ok: true,
      mode: 'git',
      version,
      branch,
      localCommit,
      remoteCommit,
      behindCount,
      updatesAvailable,
      commits,
      dirtyFiles,
      canPull: true,
      repoUrl: REPO_URL,
      message: updatesAvailable
        ? `${behindCount} new update${behindCount === 1 ? '' : 's'} available on origin/${branch}.`
        : `Up to date (${branch} @ ${localCommit || 'latest'}).`,
    };
  }

  async applyUpdate() {
    if (this.updating) {
      return { ok: false, status: 409, error: 'An update is already in progress.' };
    }
    this.updating = true;
    const cwd = process.cwd();
    try {
      if (!fs.existsSync(path.join(cwd, '.git'))) {
        return {
          ok: false,
          status: 400,
          error: 'This folder is not a git clone. Download the latest release from GitHub instead.',
        };
      }

      const git = findGitExe();
      const branchRes = await runCmd(git, ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd, timeout: 5000 });
      const branch = branchRes.ok && isValidBranch(branchRes.stdout) && branchRes.stdout !== 'HEAD'
        ? branchRes.stdout
        : 'main';

      const prevRes = await runCmd(git, ['rev-parse', '--short', 'HEAD'], { cwd, timeout: 5000 });
      const previousCommit = prevRes.ok ? prevRes.stdout : '';

      const fetchRes = await runCmd(git, ['fetch', '--quiet', 'origin', branch], { cwd, timeout: 25_000 });
      if (!fetchRes.ok) {
        return { ok: false, status: 502, error: fetchRes.error || 'Failed to fetch from GitHub.' };
      }

      const remoteRef = `origin/${branch}`;
      const diffRes = await runCmd(git, ['diff', '--name-only', `HEAD..${remoteRef}`], { cwd, timeout: 10_000 });
      const incomingFiles = diffRes.ok
        ? diffRes.stdout.split(/\r?\n/).map((f) => f.trim()).filter(Boolean)
        : [];

      if (incomingFiles.length === 0) {
        return {
          ok: true,
          alreadyUpToDate: true,
          branch,
          previousCommit,
          currentCommit: previousCommit,
          updatedFiles: [],
          depsInstalled: false,
          webRebuilt: false,
          nativeRebuilt: false,
          restartRequired: false,
          launcherChanged: false,
          message: `Already up to date (${branch} @ ${previousCommit}).`,
        };
      }

      // Guard against overwriting uncommitted local edits to files touched by this update
      const statusRes = await runCmd(git, ['status', '--porcelain'], { cwd, timeout: 5000 });
      if (statusRes.ok && statusRes.stdout) {
        const dirtySet = new Set(
          statusRes.stdout
            .split(/\r?\n/)
            .map((l) => l.replace(/^[MADRCU?!]{1,2}\s+/, '').trim().replace(/\\/g, '/'))
            .filter(Boolean)
        );
        const conflicts = incomingFiles.filter((f) => dirtySet.has(f.replace(/\\/g, '/')));
        if (conflicts.length > 0) {
          return {
            ok: false,
            status: 409,
            error: `Local uncommitted changes conflict with incoming update: ${conflicts.slice(0, 4).join(', ')}. Commit or stash them first.`,
          };
        }
      }

      const pullRes = await runCmd(git, ['pull', '--ff-only', 'origin', branch], { cwd, timeout: 45_000 });
      if (!pullRes.ok) {
        const lockedExeHint = /UnifiedControlSystem\.exe/i.test(pullRes.error)
          ? ' Close UnifiedControlSystem.exe first if it is running, then pull again.'
          : '';
        return {
          ok: false,
          status: 409,
          error: `${pullRes.error || 'git pull --ff-only failed.'}${lockedExeHint}`,
        };
      }

      const flags = classifyChangedFiles(incomingFiles);
      let depsInstalled = false;
      let webRebuilt = false;
      let nativeRebuilt = false;
      const warnings = [];

      const npmExe = process.platform === 'win32' ? 'npm.cmd' : 'npm';
      if (flags.depsChanged) {
        const installRes = await runCmd(npmExe, ['install', '--no-audit', '--no-fund'], {
          cwd,
          timeout: 180_000,
          shell: process.platform === 'win32',
        });
        if (installRes.ok) depsInstalled = true;
        else warnings.push(`npm install failed: ${installRes.error}`);
      }

      if (flags.webChanged) {
        const buildRes = await runCmd(npmExe, ['run', 'build:web'], {
          cwd,
          timeout: 120_000,
          shell: process.platform === 'win32',
        });
        if (buildRes.ok) webRebuilt = true;
        else warnings.push(`Web build failed: ${buildRes.error}`);
      }

      if (flags.nativeChanged) {
        // Release Windows file locks on native helpers before recompiling
        try { winControl.stop(); } catch {}
        try { mediaService.stop(); } catch {}
        await new Promise((r) => setTimeout(r, 450));
        const natRes = await runCmd(npmExe, ['run', 'build:native'], {
          cwd,
          timeout: 60_000,
          shell: process.platform === 'win32',
        });
        if (natRes.ok) nativeRebuilt = true;
        else warnings.push(`Native rebuild failed: ${natRes.error}`);
      }

      const curRes = await runCmd(git, ['rev-parse', '--short', 'HEAD'], { cwd, timeout: 5000 });
      const currentCommit = curRes.ok ? curRes.stdout : '';

      const actions = [];
      if (depsInstalled) actions.push('installed dependencies');
      if (webRebuilt) actions.push('rebuilt web UI');
      if (nativeRebuilt) actions.push('rebuilt native helpers');
      const detail = actions.length > 0 ? ` (${actions.join(', ')})` : '';
      const restartNote = flags.serverChanged ? ' Restart server to apply backend changes.' : '';
      const exeNote = flags.launcherChanged ? ' Launcher updated — relaunch UnifiedControlSystem.exe if open.' : '';
      const warnNote = warnings.length > 0 ? ` Warnings: ${warnings.join(' | ')}` : '';

      return {
        ok: true,
        alreadyUpToDate: false,
        branch,
        previousCommit,
        currentCommit,
        version: readPackageVersion(),
        updatedFiles: incomingFiles,
        depsInstalled,
        webRebuilt,
        nativeRebuilt,
        restartRequired: flags.serverChanged,
        launcherChanged: flags.launcherChanged,
        warnings,
        message: `Updated ${previousCommit} → ${currentCommit}${detail}.${restartNote}${exeNote}${warnNote}`,
      };
    } finally {
      this.updating = false;
    }
  }
}

export const updaterService = new UpdaterService();
