import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const MP_DIR = path.join(ROOT, 'miniprogram');

const errors = [];
const warnings = [];

function rel(p) {
  return path.relative(ROOT, p).replace(/\\/g, '/');
}

function walkFiles(dir) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === '.git') continue;
      results.push(...walkFiles(full));
    } else if (entry.isFile()) {
      results.push(full);
    }
  }
  return results;
}

function checkAppJson() {
  const appJsonPath = path.join(MP_DIR, 'app.json');
  if (!fs.existsSync(appJsonPath)) {
    errors.push('Missing miniprogram/app.json');
    return;
  }

  let appJson;
  try {
    appJson = JSON.parse(fs.readFileSync(appJsonPath, 'utf8'));
  } catch (err) {
    errors.push(`Invalid JSON in miniprogram/app.json: ${err.message}`);
    return;
  }

  const pages = Array.isArray(appJson.pages) ? appJson.pages : [];
  if (pages.length === 0) {
    errors.push('miniprogram/app.json has no pages defined');
  }

  const exts = ['.js', '.json', '.wxml', '.wxss'];
  for (const pagePath of pages) {
    for (const ext of exts) {
      const full = path.join(MP_DIR, `${pagePath}${ext}`);
      if (!fs.existsSync(full)) {
        errors.push(`Missing page file: ${rel(full)} (declared in app.json)`);
      }
    }
  }

  const tabList = appJson.tabBar && Array.isArray(appJson.tabBar.list) ? appJson.tabBar.list : [];
  for (const tab of tabList) {
    if (tab.pagePath && !pages.includes(tab.pagePath)) {
      errors.push(`tabBar pagePath "${tab.pagePath}" is not listed in app.json pages`);
    }
    for (const key of ['iconPath', 'selectedIconPath']) {
      const iconRel = tab[key];
      if (!iconRel) {
        errors.push(`tabBar item "${tab.text || tab.pagePath}" missing ${key}`);
        continue;
      }
      if (!iconRel.toLowerCase().endsWith('.png')) {
        errors.push(`tabBar ${key} "${iconRel}" must be a .png file`);
      }
      const iconFull = path.join(MP_DIR, iconRel);
      if (!fs.existsSync(iconFull)) {
        errors.push(`Missing tabBar icon: ${rel(iconFull)}`);
      }
    }
  }
}

function checkJsSyntax(files) {
  const jsFiles = files.filter((f) => f.endsWith('.js'));
  for (const file of jsFiles) {
    try {
      execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
    } catch (err) {
      const stderr = err.stderr ? String(err.stderr).trim() : err.message;
      errors.push(`JS syntax error in ${rel(file)}: ${stderr}`);
    }
  }
  return jsFiles;
}

function checkWxmlKeys(files) {
  const wxmlFiles = files.filter((f) => f.endsWith('.wxml'));
  // Match opening tags containing wx:for or wx:for-items (supports multiline tags)
  const tagRegex = /<[a-zA-Z][\w-]*\b(?:[^>"']|"[^"]*"|'[^']*')*>/g;

  for (const file of wxmlFiles) {
    const raw = fs.readFileSync(file, 'utf8');
    // Strip HTML comments before scanning
    const content = raw.replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, ' '));
    let match;
    while ((match = tagRegex.exec(content)) !== null) {
      const tag = match[0];
      if (/\bwx:for(?:-items)?\s*=/.test(tag) && !/\bwx:key\s*=/.test(tag)) {
        const line = content.slice(0, match.index).split('\n').length;
        errors.push(`Missing wx:key on wx:for tag in ${rel(file)}:${line}`);
      }
    }
  }
  return wxmlFiles;
}

function checkForbiddenFrameworks(files) {
  const forbiddenExt = /\.(ts|tsx|vue)$/i;
  const forbiddenPatterns = [
    { name: 'Taro import', regex: /(?:from\s+['"]@tarojs\/|require\(\s*['"]@tarojs\/)/ },
    { name: 'Taro global API', regex: /\bTaro\.[a-zA-Z]/ },
    { name: 'Uni-app import', regex: /(?:from\s+['"]@dcloudio\/|require\(\s*['"]@dcloudio\/)/ },
    { name: 'Uni-app global API', regex: /\buni\.[a-zA-Z]/ },
    { name: 'TypeScript module import', regex: /(?:from\s+['"][^'"]+\.tsx?['"]|require\(\s*['"][^'"]+\.tsx?['"]\))/ },
  ];

  for (const file of files) {
    if (forbiddenExt.test(file)) {
      errors.push(`Forbidden non-native file extension: ${rel(file)}`);
      continue;
    }
    if (!/\.(js|wxml|wxss|json)$/i.test(file)) continue;
    const content = fs.readFileSync(file, 'utf8');
    for (const pat of forbiddenPatterns) {
      if (pat.regex.test(content)) {
        errors.push(`Forbidden ${pat.name} detected in ${rel(file)}`);
      }
    }
  }
}

function checkIosDates(jsFiles) {
  const literalHyphenDate = /new\s+Date\s*\(\s*['"`][^'"`]*\d{4}-\d{1,2}-\d{1,2}[^'"`]*['"`]\s*\)/g;
  const dateCall = /new\s+Date\s*\(([^)]+)\)/g;

  for (const file of jsFiles) {
    const content = fs.readFileSync(file, 'utf8');
    const lines = content.split('\n');
    const hasReplaceHelper = /replace\(\s*\/-\/g\s*,\s*['"]\/['"]\s*\)/.test(content);

    let m;
    while ((m = literalHyphenDate.exec(content)) !== null) {
      const line = content.slice(0, m.index).split('\n').length;
      errors.push(`iOS-unsafe date literal in ${rel(file)}:${line}: ${m[0]}`);
    }

    while ((m = dateCall.exec(content)) !== null) {
      const arg = m[1].trim();
      const line = content.slice(0, m.index).split('\n').length;
      if (!arg) continue;
      if (/^['"`].*['"`]$/.test(arg) && arg.includes('-') && !arg.includes('replace')) {
        errors.push(`iOS-unsafe hyphenated date string in ${rel(file)}:${line}: ${m[0]}`);
      } else if (/-/.test(arg) && !/replace\(\s*\/-\/g\s*,\s*['"]\/['"]\s*\)/.test(arg)) {
        // Likely arithmetic like new Date(a - b), warn only if quotes appear
        if (/['"`]/.test(arg)) {
          errors.push(`Possible iOS-unsafe date in ${rel(file)}:${line}: ${m[0]}`);
        }
      } else if (!hasReplaceHelper && /str|dateStr/i.test(arg) && !/parseDate/.test(lines[line - 1] || '')) {
        warnings.push(`Verify iOS date normalization in ${rel(file)}:${line}: ${m[0]}`);
      }
    }
  }
}

function main() {
  if (!fs.existsSync(MP_DIR)) {
    console.error('miniprogram/ directory not found');
    process.exit(1);
  }

  checkAppJson();
  const files = walkFiles(MP_DIR);
  const jsFiles = checkJsSyntax(files);
  const wxmlFiles = checkWxmlKeys(files);
  checkForbiddenFrameworks(files);
  checkIosDates(jsFiles);

  console.log(
    `Checked miniprogram: ${jsFiles.length} JS files, ${wxmlFiles.length} WXML files, ${files.length} total files.`,
  );

  for (const w of warnings) {
    console.warn(`WARN: ${w}`);
  }

  if (errors.length > 0) {
    console.error(`\nFAILED with ${errors.length} error(s):`);
    for (const e of errors) {
      console.error(`  - ${e}`);
    }
    process.exit(1);
  }

  console.log('OK: miniprogram static checks passed.');
}

main();
