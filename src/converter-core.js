'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DEFAULT_ANIMATIONS = new Set([
  'sneak', 'sneak_walk', 'fly', 'fall_fly', 'ride', 'ride_pig', 'ride_boat',
  'ladder_up', 'ladder_idle', 'ladder_down', 'climb_walk', 'climb', 'die',
  'sleep', 'empty', 'punch_1', 'punch_2', 'sword_1', 'sword_2', 'sword_3',
  'use_right', 'use_left', 'break_right', 'break_left', 'eat_right', 'eat_left',
  'trident_throw_right', 'trident_throw_left', 'shield_block_right', 'shield_block_left',
  'brush_right', 'brush_left', 'toot_horn_right', 'toot_horn_left', 'spyglass_right',
  'spyglass_left', 'bow_right', 'bow_left', 'crossbow_right', 'crossbow_left',
  'idle', 'jump', 'swim_stand', 'swim', 'walk', 'run',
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
  ['rightleg', 'RightLeg'],
  ['rightforeleg', 'RightForeLeg'],
  ['leftleg', 'LeftLeg'],
  ['leftforeleg', 'LeftForeLeg'],
]);

function resolvePath(input, cwd = process.cwd()) {
  if (!input) return input;
  return path.resolve(cwd, String(input).trim().replace(/^"|"$/g, ''));
}

function readJsonFile(filePath) {
  const text = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`JSON 解析失败: ${filePath}\n${error.message}`);
  }
}

function writeJsonFile(filePath, value, pretty = false) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const body = pretty ? `${JSON.stringify(value, null, '\t')}\n` : JSON.stringify(value);
  fs.writeFileSync(filePath, body, 'utf8');
}

function getModelGroups(model) {
  if (!Array.isArray(model.groups)) {
    throw new Error('模型中没有 groups 数组，无法读取骨骼。');
  }

  return model.groups
    .filter((group) => group && group.name && group.uuid)
    .map((group) => ({
      name: group.name,
      uuid: group.uuid,
      origin: group.origin || [0, 0, 0],
    }));
}

function getAnimationMap(source) {
  if (!source.animations || typeof source.animations !== 'object' || Array.isArray(source.animations)) {
    throw new Error('动作文件中没有 animations 对象。');
  }
  return source.animations;
}

function listAnimations(animationMap) {
  return Object.entries(animationMap).map(([name, animation]) => ({
    name,
    length: animation.animation_length ?? animation.length ?? 0,
    bones: Object.keys(animation.bones || {}),
  }));
}

function normalizeName(value) {
  return String(value)
    .normalize('NFKC')
    .replace(/^Ieft/i, 'Left')
    .replace(/[\s_\-.]/g, '')
    .toLowerCase();
}

function buildLookup(modelGroups) {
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

  for (let i = 0; i <= left.length; i += 1) matrix[i * width] = i;
  for (let j = 0; j <= right.length; j += 1) matrix[j] = j;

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

function findBestMatch(sourceBone, modelGroups, lookup = buildLookup(modelGroups)) {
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
    if (!best || distance < best.distance) best = { group, distance };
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
    for (const boneName of Object.keys(animation?.bones || {})) bones.add(boneName);
  }
  return Array.from(bones);
}

function buildMapping(sourceBones, modelGroups) {
  const lookup = buildLookup(modelGroups);
  return sourceBones.map((sourceBone) => {
    const match = findBestMatch(sourceBone, modelGroups, lookup);
    return {
      sourceBone,
      targetBone: match.group ? match.group.name : '',
      targetUuid: match.group ? match.group.uuid : '',
      reason: match.reason,
    };
  });
}

function mappingArrayToMap(mappingArray, modelGroups) {
  const groupByName = new Map(modelGroups.map((group) => [group.name, group]));
  const map = new Map();

  for (const row of mappingArray || []) {
    const targetName = row.targetBone || row.target || '';
    map.set(row.sourceBone, targetName ? groupByName.get(targetName) || null : null);
  }

  return map;
}

function inferSnapping(animation) {
  const times = [];
  for (const bone of Object.values(animation.bones || {})) {
    for (const channelData of Object.values(bone || {})) {
      for (const [time] of numericTimeEntries(channelData)) times.push(time);
    }
  }

  const sorted = Array.from(new Set(times)).sort((left, right) => left - right);
  let minDelta = Infinity;
  for (let index = 1; index < sorted.length; index += 1) {
    const delta = sorted[index] - sorted[index - 1];
    if (delta > 1e-6 && delta < minDelta) minDelta = delta;
  }

  if (!Number.isFinite(minDelta)) return 20;
  return Math.max(1, Math.min(120, Math.round(1 / minDelta)));
}

function resolveLoopMode(sourceAnimation, requestedLoop) {
  if (requestedLoop && requestedLoop !== 'source') {
    return requestedLoop;
  }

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
  if (normalized === 'false' || normalized === 'once') {
    return 'once';
  }

  return 'once';
}

function numericTimeEntries(channelData) {
  if (!channelData || typeof channelData !== 'object') return [];
  if (Array.isArray(channelData)) return [[0, channelData]];

  return Object.entries(channelData)
    .map(([key, value]) => [Number.parseFloat(key), value])
    .filter(([time]) => Number.isFinite(time))
    .sort((left, right) => left[0] - right[0]);
}

function frameVector(frame) {
  let value = frame;
  if (frame && typeof frame === 'object' && !Array.isArray(frame)) {
    if (Object.prototype.hasOwnProperty.call(frame, 'post')) value = frame.post;
    else if (Object.prototype.hasOwnProperty.call(frame, 'pre')) value = frame.pre;
    else if (Object.prototype.hasOwnProperty.call(frame, 'value')) value = frame.value;
    else if (
      Object.prototype.hasOwnProperty.call(frame, 'x')
      || Object.prototype.hasOwnProperty.call(frame, 'y')
      || Object.prototype.hasOwnProperty.call(frame, 'z')
    ) {
      value = [frame.x || 0, frame.y || 0, frame.z || 0];
    }
  }

  if (Array.isArray(value)) return [value[0] ?? 0, value[1] ?? 0, value[2] ?? 0];
  return [value ?? 0, value ?? 0, value ?? 0];
}

function negateValue(value) {
  if (typeof value === 'number') return -value;
  const text = String(value).trim();
  if (text === '0' || text === '0.0') return '0';
  if (text.startsWith('-')) return text.slice(1);
  return `-(${text})`;
}

function convertVector(channel, frame, options) {
  const [rawX, rawY, rawZ] = frameVector(frame);
  let x = rawX;
  let y = rawY;

  if (options.axisFix !== false) {
    if (channel === 'position') {
      x = negateValue(x);
    } else if (channel === 'rotation') {
      x = negateValue(x);
      y = negateValue(y);
    }
  }

  return [x, y, rawZ];
}

function formatValue(value) {
  if (typeof value === 'string') return value;
  if (typeof value === 'number') {
    if (Math.abs(value) < 1e-9) return '0';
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
    data_points: [{ x: formatValue(x), y: formatValue(y), z: formatValue(z) }],
    uuid: crypto.randomUUID(),
    time: Math.abs(time) < 1e-9 ? 0 : Number(time.toFixed(4)),
    color: -1,
    interpolation: frameInterpolation(frame),
  };
}

function createAnimator(group) {
  return {
    name: group.name,
    type: 'bone',
    rotation_global: false,
    quaternion_interpolation: false,
    keyframes: [],
  };
}

function convertAnimation(sourceName, sourceAnimation, modelGroups, mappingArray, options = {}) {
  const mapping = mappingArrayToMap(mappingArray, modelGroups);
  const animators = {};

  if (!options.onlyKeyed) {
    for (const group of modelGroups) animators[group.uuid] = createAnimator(group);
  }

  let maxTime = Number(sourceAnimation.animation_length || 0);
  const skippedBones = [];

  for (const [sourceBone, boneData] of Object.entries(sourceAnimation.bones || {})) {
    const targetGroup = mapping.get(sourceBone);
    if (!targetGroup) {
      skippedBones.push(sourceBone);
      continue;
    }

    if (!animators[targetGroup.uuid]) animators[targetGroup.uuid] = createAnimator(targetGroup);
    const animator = animators[targetGroup.uuid];

    for (const [channel, channelData] of Object.entries(boneData || {})) {
      if (!['rotation', 'position', 'scale'].includes(channel)) continue;
      for (const [time, frame] of numericTimeEntries(channelData)) {
        maxTime = Math.max(maxTime, time);
        animator.keyframes.push(createKeyframe(channel, time, frame, options));
      }
    }
  }

  for (const animator of Object.values(animators)) {
    animator.keyframes.sort((left, right) => {
      const order = { position: 0, rotation: 1, scale: 2 };
      return left.time - right.time || (order[left.channel] || 9) - (order[right.channel] || 9);
    });
  }

  return {
    animation: {
    uuid: crypto.randomUUID(),
    name: sourceName,
    loop: resolveLoopMode(sourceAnimation, options.loop),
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
    },
    skippedBones,
  };
}

function summarizeAnimation(animation) {
  const keyedBones = [];
  let keyframes = 0;
  const channels = {};
  let maxTime = 0;

  for (const animator of Object.values(animation.animators || {})) {
    const count = animator.keyframes?.length || 0;
    if (count > 0) keyedBones.push({ bone: animator.name, keyframes: count });
    for (const keyframe of animator.keyframes || []) {
      keyframes += 1;
      maxTime = Math.max(maxTime, Number(keyframe.time || 0));
      channels[keyframe.channel] = (channels[keyframe.channel] || 0) + 1;
    }
  }

  return {
    name: animation.name,
    length: animation.length,
    loop: animation.loop,
    snapping: animation.snapping,
    keyframes,
    maxTime,
    channels,
    keyedBones,
  };
}

function convertSelected(animationMap, selectedNames, modelGroups, mappingArray, options) {
  return selectedNames.map((name) => {
    if (!animationMap[name]) throw new Error(`动作文件里找不到动画: ${name}`);
    return convertAnimation(name, animationMap[name], modelGroups, mappingArray, options);
  });
}

function applyConvertedAnimations(model, convertedAnimations, options = {}) {
  const before = Array.isArray(model.animations) ? model.animations.length : 0;
  const convertedNames = new Set(convertedAnimations.map((animation) => animation.name));
  const removedDefaults = [];
  const replaced = [];

  model.animations = Array.isArray(model.animations) ? model.animations : [];
  model.animations = model.animations.filter((animation) => {
    const name = animation?.name;
    if (options.removeDefaults && DEFAULT_ANIMATIONS.has(name)) {
      removedDefaults.push(name);
      return false;
    }
    if (convertedNames.has(name)) {
      replaced.push(name);
      return false;
    }
    return true;
  });

  model.animations.push(...convertedAnimations);

  return {
    before,
    after: model.animations.length,
    removedDefaults,
    replaced,
    remaining: model.animations.map((animation) => animation.name),
  };
}

function createBackup(filePath) {
  const parsed = path.parse(filePath);
  const stamp = new Date().toISOString().replace(/[-:T]/g, '').replace(/\..+$/, '');
  const backupPath = path.join(parsed.dir, `${parsed.base}.bak-${stamp}`);
  fs.copyFileSync(filePath, backupPath);
  return backupPath;
}

function defaultPaths() {
  const downloads = path.join(process.env.USERPROFILE || process.env.HOME || process.cwd(), 'Downloads');
  const animationFiles = fs.existsSync(downloads)
    ? fs.readdirSync(downloads)
      .filter((name) => name.toLowerCase().endsWith('.animation.json'))
      .map((name) => path.join(downloads, name))
    : [];

  return {
    downloads,
    modelPath: fs.existsSync(path.join(downloads, 'steve.bbmodel')) ? path.join(downloads, 'steve.bbmodel') : '',
    animationFiles,
  };
}

module.exports = {
  DEFAULT_ANIMATIONS,
  resolvePath,
  readJsonFile,
  writeJsonFile,
  getModelGroups,
  getAnimationMap,
  listAnimations,
  collectSourceBones,
  buildMapping,
  convertSelected,
  applyConvertedAnimations,
  createBackup,
  defaultPaths,
  summarizeAnimation,
};
