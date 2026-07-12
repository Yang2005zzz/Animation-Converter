#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const readline = require('readline');
const crypto = require('crypto');

const DEFAULT_ANIMATIONS = new Set([
  'sneak',
  'sneak_walk',
  'fly',
  'fall_fly',
  'ride',
  'ride_pig',
  'ride_boat',
  'ladder_up',
  'ladder_idle',
  'ladder_down',
  'climb_walk',
  'climb',
  'die',
  'sleep',
  'empty',
  'punch_1',
  'punch_2',
  'sword_1',
  'sword_2',
  'sword_3',
  'use_right',
  'use_left',
  'break_right',
  'break_left',
  'eat_right',
  'eat_left',
  'trident_throw_right',
  'trident_throw_left',
  'shield_block_right',
  'shield_block_left',
  'brush_right',
  'brush_left',
  'toot_horn_right',
  'toot_horn_left',
  'spyglass_right',
  'spyglass_left',
  'bow_right',
  'bow_left',
  'crossbow_right',
  'crossbow_left',
  'idle',
  'jump',
  'swim_stand',
  'swim',
  'walk',
  'run',
]);

const COMMON_ALIASES = new Map([
  ['head', 'Head'],
  ['body', 'Body'],
  ['root', 'Root'],
  ['rightarm', 'RightArm'],
  ['rightforearm', 'RightForeArm'],
  ['rightitem', 'RightItem'],
  ['leftarm', 'LeftArm'],
  ['leftforearm', 'LeftForeArm'],
  ['leftitem', 'LeftItem'],
  ['ieftitem', 'LeftItem'],
  ['leftleg', 'LeftLeg'],
  ['leftforeleg', 'LeftForeLeg'],
  ['rightleg', 'RightLeg'],
  ['rightforeleg', 'RightForeLeg'],
]);

function parseArgs(argv) {
  const args = {
    selectedAnimations: [],
  };

  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    const next = argv[index + 1];

    if (token === '-m' || token === '--model') {
      args.model = next;
      index += 1;
    } else if (token === '-a' || token === '--animation') {
      args.animation = next;
      index += 1;
    } else if (token === '-o' || token === '--out') {
      args.out = next;
      index += 1;
    } else if (token === '-n' || token === '--animation-name' || token === '--name') {
      args.selectedAnimations.push(next);
      index += 1;
    } else if (token === '--animations') {
      args.selectedAnimations.push(...splitList(next));
      index += 1;
    } else if (token === '--all') {
      args.all = true;
    } else if (token === '--yes' || token === '-y') {
      args.yes = true;
    } else if (token === '--manual') {
      args.manual = true;
    } else if (token === '--remove-defaults') {
      args.removeDefaults = true;
    } else if (token === '--dry-run') {
      args.dryRun = true;
    } else if (token === '--no-axis-fix') {
      args.axisFix = false;
    } else if (token === '--only-keyed') {
      args.onlyKeyed = true;
    } else if (token === '--list') {
      args.list = true;
    } else if (token === '--help' || token === '-h') {
      args.help = true;
    } else {
      throw new Error(`Unknown argument: ${token}`);
    }
  }

  if (args.axisFix !== false) {
    args.axisFix = true;
  }

  return args;
}

function splitList(value) {
  if (!value) {
    return [];
  }
  return String(value)
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

function printHelp() {
  console.log(`用法:
  npm run convert -- --model <模型.bbmodel> --animation <动作.animation.json>
  npm run convert -- --model <模型.bbmodel> --animation <动作.animation.json> --animation-name 剑仙瞬斩 --out <输出.bbmodel>

常用参数:
  -m, --model              当前 Blockbench .bbmodel 模型
  -a, --animation          Bedrock/GeckoLib .animation.json 动作文件
  -n, --animation-name     指定转换的动作名，可重复传入
      --animations         逗号分隔的动作名列表
      --all                转换动作文件里的全部动作
  -o, --out                输出模型路径；不传则覆盖 --model，并自动备份
  -y, --yes               使用自动匹配，不进入手动确认
      --manual             强制进入骨骼映射手动修改
      --remove-defaults    移除模型内置默认动作 idle/walk/run/sword_* 等
      --dry-run            只显示结果，不写文件
      --no-axis-fix        不执行 Bedrock 到 .bbmodel 的轴向修正
      --only-keyed         只写入有关键帧的骨骼 animator
      --list               只列出动作和骨骼，不转换
`);
}

function readJsonFile(filePath) {
  const text = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`JSON 解析失败: ${filePath}\n${error.message}`);
  }
}

function writeJsonFile(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(data, null, 0), 'utf8');
}

function fileExists(filePath) {
  return Boolean(filePath && fs.existsSync(filePath));
}

function resolveUserPath(input) {
  if (!input) {
    return input;
  }
  const cleaned = String(input).trim().replace(/^"|"$/g, '');
  return path.resolve(process.cwd(), cleaned);
}

function createPrompt() {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  function ask(question, defaultValue = '') {
    const suffix = defaultValue ? ` [${defaultValue}]` : '';
    return new Promise((resolve) => {
      rl.question(`${question}${suffix}: `, (answer) => {
        const trimmed = answer.trim();
        resolve(trimmed || defaultValue);
      });
    });
  }

  function close() {
    rl.close();
  }

  return { ask, close };
}

async function ensureInputPaths(args, prompt) {
  const defaultModel = path.join(process.env.USERPROFILE || '', 'Downloads', 'steve.bbmodel');

  while (!fileExists(args.model)) {
    if (args.yes) {
      throw new Error(`模型文件不存在: ${args.model || '(未提供)'}`);
    }
    args.model = resolveUserPath(await prompt.ask('当前模型 .bbmodel 路径', fileExists(defaultModel) ? defaultModel : ''));
  }

  while (!fileExists(args.animation)) {
    if (args.yes) {
      throw new Error(`动作文件不存在: ${args.animation || '(未提供)'}`);
    }
    args.animation = resolveUserPath(await prompt.ask('动作 .animation.json 路径'));
  }

  if (args.out) {
    args.out = resolveUserPath(args.out);
  }
}

function getModelGroups(model) {
  if (!Array.isArray(model.groups)) {
    throw new Error('模型中没有 groups 数组，无法匹配骨骼。');
  }

  return model.groups
    .filter((group) => group && group.name && group.uuid)
    .map((group) => ({
      name: group.name,
      uuid: group.uuid,
      origin: group.origin || [0, 0, 0],
    }));
}

function getAnimations(source) {
  if (!source.animations || typeof source.animations !== 'object' || Array.isArray(source.animations)) {
    throw new Error('动作文件中没有 animations 对象。');
  }
  return source.animations;
}

function normalizeName(value) {
  return String(value)
    .normalize('NFKC')
    .replace(/^Ieft/i, 'Left')
    .replace(/[\s_\-.]/g, '')
    .toLowerCase();
}

function buildModelLookup(modelGroups) {
  const exact = new Map();
  const lower = new Map();
  const normalized = new Map();

  for (const group of modelGroups) {
    exact.set(group.name, group);
    lower.set(group.name.toLowerCase(), group);
    normalized.set(normalizeName(group.name), group);
  }

  return { exact, lower, normalized };
}

function levenshtein(left, right) {
  const width = right.length + 1;
  const matrix = new Array((left.length + 1) * width);

  for (let i = 0; i <= left.length; i += 1) {
    matrix[i * width] = i;
  }
  for (let j = 0; j <= right.length; j += 1) {
    matrix[j] = j;
  }

  for (let i = 1; i <= left.length; i += 1) {
    for (let j = 1; j <= right.length; j += 1) {
      const cost = left[i - 1] === right[j - 1] ? 0 : 1;
      matrix[i * width + j] = Math.min(
        matrix[(i - 1) * width + j] + 1,
        matrix[i * width + j - 1] + 1,
        matrix[(i - 1) * width + j - 1] + cost,
      );
    }
  }

  return matrix[left.length * width + right.length];
}

function findBestMatch(sourceBone, modelGroups, lookup) {
  if (lookup.exact.has(sourceBone)) {
    return { group: lookup.exact.get(sourceBone), reason: 'exact' };
  }

  const lower = sourceBone.toLowerCase();
  if (lookup.lower.has(lower)) {
    return { group: lookup.lower.get(lower), reason: 'case-insensitive' };
  }

  const normalized = normalizeName(sourceBone);
  const alias = COMMON_ALIASES.get(normalized);
  if (alias && lookup.exact.has(alias)) {
    return { group: lookup.exact.get(alias), reason: 'alias' };
  }

  if (lookup.normalized.has(normalized)) {
    return { group: lookup.normalized.get(normalized), reason: 'normalized' };
  }

  let best = null;
  for (const group of modelGroups) {
    const distance = levenshtein(normalized, normalizeName(group.name));
    if (!best || distance < best.distance) {
      best = { group, distance };
    }
  }

  if (best && best.distance <= 2) {
    return { group: best.group, reason: `fuzzy:${best.distance}` };
  }

  return { group: null, reason: 'unmatched' };
}

function collectSourceBones(animationMap, selectedNames) {
  const bones = new Set();
  for (const name of selectedNames) {
    const animation = animationMap[name];
    if (!animation || !animation.bones) {
      continue;
    }
    for (const boneName of Object.keys(animation.bones)) {
      bones.add(boneName);
    }
  }
  return Array.from(bones);
}

function buildAutoMapping(sourceBones, modelGroups) {
  const lookup = buildModelLookup(modelGroups);
  const mapping = new Map();

  for (const bone of sourceBones) {
    mapping.set(bone, findBestMatch(bone, modelGroups, lookup));
  }

  return mapping;
}

function printModelBones(modelGroups) {
  console.log('\n当前模型骨骼:');
  modelGroups.forEach((group, index) => {
    console.log(`  [${index + 1}] ${group.name}  ${group.uuid}`);
  });
}

function printMappingTable(sourceBones, mapping) {
  const rows = sourceBones.map((source, index) => {
    const match = mapping.get(source);
    return {
      index: index + 1,
      source,
      target: match && match.group ? match.group.name : '(跳过/未匹配)',
      reason: match ? match.reason : 'unmatched',
    };
  });

  const sourceWidth = Math.max(10, ...rows.map((row) => row.source.length));
  const targetWidth = Math.max(12, ...rows.map((row) => row.target.length));

  console.log('\n骨骼匹配表:');
  console.log(`  #  ${pad('动作骨骼名', sourceWidth)}  ${pad('当前模型骨骼名', targetWidth)}  匹配方式`);
  console.log(`  ${'-'.repeat(4 + sourceWidth + targetWidth + 12)}`);
  for (const row of rows) {
    console.log(`  ${String(row.index).padStart(2)} ${pad(row.source, sourceWidth)}  ${pad(row.target, targetWidth)}  ${row.reason}`);
  }
}

function pad(value, width) {
  const text = String(value);
  const visualLength = Array.from(text).length;
  return text + ' '.repeat(Math.max(0, width - visualLength));
}

function resolveSourceBone(token, sourceBones) {
  const text = String(token).trim();
  const index = Number.parseInt(text, 10);
  if (Number.isInteger(index) && String(index) === text && index >= 1 && index <= sourceBones.length) {
    return sourceBones[index - 1];
  }
  return sourceBones.find((bone) => bone === text) || sourceBones.find((bone) => bone.toLowerCase() === text.toLowerCase()) || null;
}

function resolveModelBone(token, modelGroups) {
  const text = String(token).trim();
  if (!text) {
    return null;
  }

  const index = Number.parseInt(text, 10);
  if (Number.isInteger(index) && String(index) === text && index >= 1 && index <= modelGroups.length) {
    return modelGroups[index - 1];
  }

  return modelGroups.find((group) => group.name === text)
    || modelGroups.find((group) => group.name.toLowerCase() === text.toLowerCase())
    || modelGroups.find((group) => normalizeName(group.name) === normalizeName(text))
    || null;
}

async function editMappingIfNeeded(args, prompt, sourceBones, modelGroups, mapping) {
  const unmatched = sourceBones.filter((bone) => !mapping.get(bone) || !mapping.get(bone).group);

  if (args.yes && !args.manual && unmatched.length === 0) {
    return;
  }

  if (args.yes && unmatched.length > 0 && !args.manual) {
    console.log(`\n警告: 有 ${unmatched.length} 个骨骼未匹配，将跳过: ${unmatched.join(', ')}`);
    return;
  }

  let shouldEdit = args.manual || unmatched.length > 0;
  if (!shouldEdit) {
    const answer = await prompt.ask('是否手动修改骨骼匹配? 输入 y 修改，直接回车跳过', 'n');
    shouldEdit = answer.toLowerCase().startsWith('y');
  }

  if (!shouldEdit) {
    return;
  }

  printModelBones(modelGroups);
  console.log('\n手动修改格式:');
  console.log('  动作骨骼名=模型骨骼名');
  console.log('  动作骨骼序号=模型骨骼序号');
  console.log('  动作骨骼名=        表示跳过这个骨骼');
  console.log('  ?                 重新显示模型骨骼');
  console.log('  直接回车           完成修改');

  for (;;) {
    printMappingTable(sourceBones, mapping);
    const command = await prompt.ask('修改映射');
    if (!command) {
      break;
    }
    if (command === '?') {
      printModelBones(modelGroups);
      continue;
    }

    const eqIndex = command.indexOf('=');
    if (eqIndex === -1) {
      console.log('格式不正确，需要使用 “动作骨骼=模型骨骼”。');
      continue;
    }

    const left = command.slice(0, eqIndex).trim();
    const right = command.slice(eqIndex + 1).trim();
    const sourceBone = resolveSourceBone(left, sourceBones);
    if (!sourceBone) {
      console.log(`找不到动作骨骼: ${left}`);
      continue;
    }

    if (!right) {
      mapping.set(sourceBone, { group: null, reason: 'manual-skip' });
      continue;
    }

    const modelBone = resolveModelBone(right, modelGroups);
    if (!modelBone) {
      console.log(`找不到模型骨骼: ${right}`);
      continue;
    }

    mapping.set(sourceBone, { group: modelBone, reason: 'manual' });
  }
}

async function selectAnimations(args, prompt, animationMap) {
  const names = Object.keys(animationMap);
  if (names.length === 0) {
    throw new Error('动作文件里没有可转换的动画。');
  }

  if (args.all) {
    return names;
  }

  if (args.selectedAnimations.length > 0) {
    const missing = args.selectedAnimations.filter((name) => !animationMap[name]);
    if (missing.length > 0) {
      throw new Error(`动作文件里找不到这些动画: ${missing.join(', ')}`);
    }
    return Array.from(new Set(args.selectedAnimations));
  }

  console.log('\n动作文件中的动画:');
  names.forEach((name, index) => {
    const length = animationMap[name] && animationMap[name].animation_length;
    console.log(`  [${index + 1}] ${name}  length=${length ?? '(未知)'}`);
  });

  if (args.yes) {
    return names;
  }

  const answer = await prompt.ask('选择要转换的动作，输入序号/名称/逗号列表，回车表示全部', 'all');
  if (answer.toLowerCase() === 'all') {
    return names;
  }

  const selected = splitList(answer).map((token) => {
    const index = Number.parseInt(token, 10);
    if (Number.isInteger(index) && String(index) === token && index >= 1 && index <= names.length) {
      return names[index - 1];
    }
    return token;
  });

  const missing = selected.filter((name) => !animationMap[name]);
  if (missing.length > 0) {
    throw new Error(`动作文件里找不到这些动画: ${missing.join(', ')}`);
  }

  return Array.from(new Set(selected));
}

function frameVector(frame) {
  let value = frame;
  if (frame && typeof frame === 'object' && !Array.isArray(frame)) {
    if (Object.prototype.hasOwnProperty.call(frame, 'post')) {
      value = frame.post;
    } else if (Object.prototype.hasOwnProperty.call(frame, 'pre')) {
      value = frame.pre;
    } else if (Object.prototype.hasOwnProperty.call(frame, 'value')) {
      value = frame.value;
    } else if (Object.prototype.hasOwnProperty.call(frame, 'x') || Object.prototype.hasOwnProperty.call(frame, 'y') || Object.prototype.hasOwnProperty.call(frame, 'z')) {
      value = [frame.x || 0, frame.y || 0, frame.z || 0];
    }
  }

  if (Array.isArray(value)) {
    return [value[0] ?? 0, value[1] ?? 0, value[2] ?? 0];
  }

  return [value ?? 0, value ?? 0, value ?? 0];
}

function negateValue(value) {
  if (typeof value === 'number') {
    return -value;
  }
  const text = String(value).trim();
  if (text === '0' || text === '0.0') {
    return '0';
  }
  if (text.startsWith('-')) {
    return text.slice(1);
  }
  return `-(${text})`;
}

function convertVector(channel, frame, options) {
  const [rawX, rawY, rawZ] = frameVector(frame);
  let x = rawX;
  let y = rawY;
  const z = rawZ;

  if (options.axisFix) {
    if (channel === 'position') {
      x = negateValue(x);
    } else if (channel === 'rotation') {
      x = negateValue(x);
      y = negateValue(y);
    }
  }

  return [x, y, z];
}

function formatValue(value) {
  if (typeof value === 'string') {
    return value;
  }
  if (typeof value === 'number') {
    if (Math.abs(value) < 1e-9) {
      return '0';
    }
    return Number.isInteger(value) ? String(value) : value.toFixed(8).replace(/0+$/g, '').replace(/\.$/g, '');
  }
  return String(value);
}

function frameInterpolation(frame) {
  if (frame && typeof frame === 'object' && !Array.isArray(frame)) {
    return frame.lerp_mode || frame.interpolation || 'linear';
  }
  return 'linear';
}

function createKeyframe(channel, time, frame, options) {
  const [x, y, z] = convertVector(channel, frame, options);
  return {
    channel,
    data_points: [{
      x: formatValue(x),
      y: formatValue(y),
      z: formatValue(z),
    }],
    uuid: crypto.randomUUID(),
    time: Math.abs(time) < 1e-9 ? 0 : Number(time.toFixed(4)),
    color: -1,
    interpolation: frameInterpolation(frame),
  };
}

function createEmptyAnimator(group) {
  return {
    name: group.name,
    type: 'bone',
    rotation_global: false,
    quaternion_interpolation: false,
    keyframes: [],
  };
}

function numericTimeEntries(channelData) {
  if (!channelData || typeof channelData !== 'object') {
    return [];
  }

  if (Array.isArray(channelData)) {
    return [[0, channelData]];
  }

  return Object.entries(channelData)
    .map(([key, value]) => [Number.parseFloat(key), value])
    .filter(([time]) => Number.isFinite(time))
    .sort((left, right) => left[0] - right[0]);
}

function inferSnapping(animation) {
  const times = [];
  for (const bone of Object.values(animation.bones || {})) {
    for (const channelData of Object.values(bone || {})) {
      for (const [time] of numericTimeEntries(channelData)) {
        times.push(time);
      }
    }
  }

  const sorted = Array.from(new Set(times)).sort((left, right) => left - right);
  let minDelta = Infinity;
  for (let index = 1; index < sorted.length; index += 1) {
    const delta = sorted[index] - sorted[index - 1];
    if (delta > 1e-6 && delta < minDelta) {
      minDelta = delta;
    }
  }

  if (!Number.isFinite(minDelta)) {
    return 20;
  }

  return Math.max(1, Math.min(120, Math.round(1 / minDelta)));
}

function resolveLoopMode(sourceAnimation) {
  const sourceLoop = sourceAnimation.loop;
  if (sourceLoop === true) {
    return 'loop';
  }
  if (sourceLoop === false || sourceLoop == null) {
    return 'once';
  }

  const normalized = String(sourceLoop).trim().toLowerCase();
  if (normalized === 'true' || normalized === 'loop') {
    return 'loop';
  }
  if (normalized === 'hold' || normalized === 'hold_on_last_frame') {
    return 'hold';
  }
  return 'once';
}

function convertAnimation(sourceName, sourceAnimation, modelGroups, mapping, options) {
  const groupByName = new Map(modelGroups.map((group) => [group.name, group]));
  const animators = {};

  if (!options.onlyKeyed) {
    for (const group of modelGroups) {
      animators[group.uuid] = createEmptyAnimator(group);
    }
  }

  let maxTime = Number(sourceAnimation.animation_length || 0);

  for (const [sourceBone, boneData] of Object.entries(sourceAnimation.bones || {})) {
    const match = mapping.get(sourceBone);
    if (!match || !match.group) {
      continue;
    }

    const targetGroup = groupByName.get(match.group.name);
    if (!targetGroup) {
      continue;
    }

    if (!animators[targetGroup.uuid]) {
      animators[targetGroup.uuid] = createEmptyAnimator(targetGroup);
    }

    const animator = animators[targetGroup.uuid];
    for (const [channel, channelData] of Object.entries(boneData || {})) {
      if (!['rotation', 'position', 'scale'].includes(channel)) {
        continue;
      }

      for (const [time, frame] of numericTimeEntries(channelData)) {
        maxTime = Math.max(maxTime, time);
        animator.keyframes.push(createKeyframe(channel, time, frame, options));
      }
    }
  }

  for (const animator of Object.values(animators)) {
    animator.keyframes.sort((left, right) => {
      const channelOrder = { position: 0, rotation: 1, scale: 2 };
      return left.time - right.time || (channelOrder[left.channel] || 9) - (channelOrder[right.channel] || 9);
    });
  }

  return {
    uuid: crypto.randomUUID(),
    name: sourceName,
    loop: resolveLoopMode(sourceAnimation),
    override: false,
    length: Number(maxTime.toFixed(4)),
    snapping: inferSnapping(sourceAnimation),
    selected: false,
    group_name: '',
    scope: 0,
    anim_time_update: '',
    blend_weight: '',
    start_delay: '',
    loop_delay: '',
    animators,
  };
}

function createBackup(filePath) {
  const parsed = path.parse(filePath);
  const stamp = new Date()
    .toISOString()
    .replace(/[-:T]/g, '')
    .replace(/\..+$/, '');
  const backupPath = path.join(parsed.dir, `${parsed.base}.bak-${stamp}`);
  fs.copyFileSync(filePath, backupPath);
  return backupPath;
}

function summarizeConverted(convertedAnimations) {
  console.log('\n转换结果:');
  for (const animation of convertedAnimations) {
    let keyframes = 0;
    const keyedBones = [];
    for (const animator of Object.values(animation.animators || {})) {
      const count = animator.keyframes ? animator.keyframes.length : 0;
      keyframes += count;
      if (count > 0) {
        keyedBones.push(`${animator.name}=${count}`);
      }
    }
    console.log(`  ${animation.name}: length=${animation.length}, snapping=${animation.snapping}, keyframes=${keyframes}`);
    console.log(`    ${keyedBones.join(', ')}`);
  }
}

function listSource(animationMap, modelGroups) {
  console.log('\n动作文件中的动画:');
  for (const [name, animation] of Object.entries(animationMap)) {
    const bones = Object.keys(animation.bones || {});
    console.log(`  ${name}: length=${animation.animation_length ?? '(未知)'}, bones=${bones.join(', ')}`);
  }
  printModelBones(modelGroups);
}

async function maybeAskRemoveDefaults(args, prompt) {
  if (args.removeDefaults || args.yes) {
    return Boolean(args.removeDefaults);
  }
  const answer = await prompt.ask('是否移除模型默认动作 idle/walk/run/sword_* 等? 输入 y 移除，回车保留', 'n');
  return answer.toLowerCase().startsWith('y');
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    printHelp();
    return;
  }

  const prompt = createPrompt();
  try {
    args.model = resolveUserPath(args.model);
    args.animation = resolveUserPath(args.animation);
    args.out = args.out ? resolveUserPath(args.out) : undefined;

    await ensureInputPaths(args, prompt);

    const model = readJsonFile(args.model);
    const source = readJsonFile(args.animation);
    const modelGroups = getModelGroups(model);
    const animationMap = getAnimations(source);

    if (args.list) {
      listSource(animationMap, modelGroups);
      return;
    }

    const selectedNames = await selectAnimations(args, prompt, animationMap);
    const sourceBones = collectSourceBones(animationMap, selectedNames);
    const mapping = buildAutoMapping(sourceBones, modelGroups);

    printModelBones(modelGroups);
    printMappingTable(sourceBones, mapping);

    await editMappingIfNeeded(args, prompt, sourceBones, modelGroups, mapping);

    const convertedAnimations = selectedNames.map((name) => convertAnimation(
      name,
      animationMap[name],
      modelGroups,
      mapping,
      {
        axisFix: args.axisFix,
        onlyKeyed: Boolean(args.onlyKeyed),
      },
    ));

    summarizeConverted(convertedAnimations);

    const removeDefaults = await maybeAskRemoveDefaults(args, prompt);
    const convertedNames = new Set(convertedAnimations.map((animation) => animation.name));
    const before = Array.isArray(model.animations) ? model.animations.length : 0;
    model.animations = Array.isArray(model.animations) ? model.animations : [];

    const removedDefaultNames = [];
    const removedSameNames = [];
    model.animations = model.animations.filter((animation) => {
      const name = animation && animation.name;
      if (removeDefaults && DEFAULT_ANIMATIONS.has(name)) {
        removedDefaultNames.push(name);
        return false;
      }
      if (convertedNames.has(name)) {
        removedSameNames.push(name);
        return false;
      }
      return true;
    });
    model.animations.push(...convertedAnimations);

    const outputPath = args.out || args.model;
    const isInPlace = path.resolve(outputPath) === path.resolve(args.model);

    if (args.dryRun) {
      console.log('\n--dry-run 已启用，没有写入文件。');
      console.log(`将移除默认动作: ${removedDefaultNames.length}`);
      console.log(`将替换同名动作: ${removedSameNames.length}`);
      console.log(`动作数量: ${before} -> ${model.animations.length}`);
      return;
    }

    let backupPath = null;
    if (isInPlace) {
      backupPath = createBackup(args.model);
    }

    writeJsonFile(outputPath, model);

    console.log('\n写入完成:');
    console.log(`  输出模型: ${outputPath}`);
    if (backupPath) {
      console.log(`  备份文件: ${backupPath}`);
    }
    console.log(`  移除默认动作: ${removedDefaultNames.length}`);
    console.log(`  替换同名动作: ${removedSameNames.length}`);
    console.log(`  动作数量: ${before} -> ${model.animations.length}`);
  } finally {
    prompt.close();
  }
}

main().catch((error) => {
  console.error(`\n错误: ${error.message}`);
  process.exitCode = 1;
});
