'use strict';

const state = {
  modelBones: [],
  sourceAnimations: [],
  modelAnimations: [],
  mapping: [],
};

const els = {
  statusLine: document.querySelector('#statusLine'),
  modelPath: document.querySelector('#modelPath'),
  animationPath: document.querySelector('#animationPath'),
  outputPath: document.querySelector('#outputPath'),
  modelBrowseBtn: document.querySelector('#modelBrowseBtn'),
  animationBrowseBtn: document.querySelector('#animationBrowseBtn'),
  outputBrowseBtn: document.querySelector('#outputBrowseBtn'),
  animationCandidates: document.querySelector('#animationCandidates'),
  matchBtn: document.querySelector('#matchBtn'),
  convertBtn: document.querySelector('#convertBtn'),
  selectAllBtn: document.querySelector('#selectAllBtn'),
  animationList: document.querySelector('#animationList'),
  modelBones: document.querySelector('#modelBones'),
  mappingBody: document.querySelector('#mappingBody'),
  mappingCount: document.querySelector('#mappingCount'),
  modelBoneCount: document.querySelector('#modelBoneCount'),
  axisFix: document.querySelector('#axisFix'),
  removeDefaults: document.querySelector('#removeDefaults'),
  onlyKeyed: document.querySelector('#onlyKeyed'),
  dryRun: document.querySelector('#dryRun'),
  resultBox: document.querySelector('#resultBox'),
};

function setStatus(text, error = false) {
  els.statusLine.textContent = text;
  els.statusLine.classList.toggle('error', error);
}

function setResult(value) {
  els.resultBox.textContent = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
}

async function api(path, payload = null) {
  const response = await fetch(path, {
    method: payload ? 'POST' : 'GET',
    headers: payload ? { 'content-type': 'application/json' } : undefined,
    body: payload ? JSON.stringify(payload) : undefined,
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || `请求失败: ${response.status}`);
  return data;
}

function payloadBase() {
  return {
    modelPath: els.modelPath.value.trim(),
    animationPath: els.animationPath.value.trim(),
  };
}

function selectedNames() {
  return Array.from(document.querySelectorAll('.animation-check:checked')).map((input) => input.value);
}

function renderAnimations() {
  if (state.sourceAnimations.length === 0) {
    els.animationList.className = 'list-pane empty';
    els.animationList.textContent = '未读取';
    return;
  }

  els.animationList.className = 'list-pane';
  els.animationList.innerHTML = '';
  for (const animation of state.sourceAnimations) {
    const label = document.createElement('label');
    label.className = 'animation-row';
    label.innerHTML = `
      <input class="animation-check" type="checkbox" value="${escapeHtml(animation.name)}">
      <span>
        <span class="row-title">${escapeHtml(animation.name)}</span>
        <span class="row-meta">length=${escapeHtml(animation.length)} · bones=${escapeHtml(animation.bones.join(', '))}</span>
      </span>
    `;
    els.animationList.appendChild(label);
  }
}

function renderModelBones() {
  els.modelBoneCount.textContent = String(state.modelBones.length);
  if (state.modelBones.length === 0) {
    els.modelBones.className = 'list-pane empty';
    els.modelBones.textContent = '未读取';
    return;
  }

  els.modelBones.className = 'list-pane';
  els.modelBones.innerHTML = '';
  for (const bone of state.modelBones) {
    const row = document.createElement('div');
    row.className = 'bone-row';
    row.innerHTML = `
      <span class="metric">${state.modelBones.indexOf(bone) + 1}</span>
      <span>
        <span class="row-title">${escapeHtml(bone.name)}</span>
        <span class="row-meta">${escapeHtml(bone.uuid)}</span>
      </span>
    `;
    els.modelBones.appendChild(row);
  }
}

function renderMapping() {
  els.mappingCount.textContent = String(state.mapping.length);
  if (state.mapping.length === 0) {
    els.mappingBody.innerHTML = '<tr><td colspan="3" class="empty-cell">未匹配</td></tr>';
    return;
  }

  els.mappingBody.innerHTML = '';
  for (const row of state.mapping) {
    const tr = document.createElement('tr');
    const reasonClass = row.reason === 'unmatched' ? 'reason unmatched' : 'reason';
    tr.innerHTML = `
      <td><span class="source-name">${escapeHtml(row.sourceBone)}</span></td>
      <td>${targetSelect(row)}</td>
      <td><span class="${reasonClass}">${escapeHtml(row.reason)}</span></td>
    `;
    els.mappingBody.appendChild(tr);
  }
}

function targetSelect(row) {
  const options = ['<option value="">跳过</option>'].concat(state.modelBones.map((bone) => {
    const selected = bone.name === row.targetBone ? ' selected' : '';
    return `<option value="${escapeHtml(bone.name)}"${selected}>${escapeHtml(bone.name)}</option>`;
  }));
  return `<select class="mapping-select" data-source="${escapeHtml(row.sourceBone)}">${options.join('')}</select>`;
}

function collectMapping() {
  return Array.from(document.querySelectorAll('.mapping-select')).map((select) => ({
    sourceBone: select.dataset.source,
    targetBone: select.value,
  }));
}

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

async function loadDefaults() {
  const defaults = await api('/api/defaults');
  if (defaults.modelPath) els.modelPath.value = defaults.modelPath;
  if (defaults.animationFiles?.length) {
    els.animationPath.value = defaults.animationFiles[0];
    els.animationCandidates.innerHTML = defaults.animationFiles
      .map((file) => `<option value="${escapeHtml(file)}"></option>`)
      .join('');
  }
}

async function readFiles() {
  setStatus('正在读取文件');
  const data = await api('/api/read', payloadBase());
  state.modelBones = data.modelBones || [];
  state.sourceAnimations = data.sourceAnimations || [];
  state.modelAnimations = data.modelAnimations || [];
  state.mapping = [];
  renderAnimations();
  renderModelBones();
  renderMapping();
  setResult({
    modelAnimations: state.modelAnimations,
    sourceAnimations: state.sourceAnimations.map((animation) => animation.name),
  });
  setStatus(`已读取：模型骨骼 ${state.modelBones.length} 个，动作 ${state.sourceAnimations.length} 个`);
}

async function autoMatch() {
  if (state.sourceAnimations.length === 0) await readFiles();
  const names = selectedNames();
  const data = await api('/api/match', {
    ...payloadBase(),
    selectedNames: names.length ? names : state.sourceAnimations.map((animation) => animation.name),
  });
  state.modelBones = data.modelBones || state.modelBones;
  state.mapping = data.mapping || [];
  renderModelBones();
  renderMapping();
  setResult({ selectedNames: data.selectedNames, mapping: state.mapping });
  setStatus(`已匹配 ${state.mapping.length} 个动作骨骼`);
}

async function convert() {
  if (state.mapping.length === 0) await autoMatch();
  const names = selectedNames();
  const data = await api('/api/convert', {
    ...payloadBase(),
    outputPath: els.outputPath.value.trim(),
    selectedNames: names.length ? names : state.sourceAnimations.map((animation) => animation.name),
    mapping: collectMapping(),
    options: {
      axisFix: els.axisFix.checked,
      removeDefaults: els.removeDefaults.checked,
      onlyKeyed: els.onlyKeyed.checked,
      dryRun: els.dryRun.checked,
    },
  });
  setResult(data);
  setStatus(data.dryRun ? '预览完成，未写入文件' : `转换完成：${data.outputPath}`);
}

function selectAllAnimations() {
  const checks = Array.from(document.querySelectorAll('.animation-check'));
  const allChecked = checks.length > 0 && checks.every((input) => input.checked);
  checks.forEach((input) => {
    input.checked = !allChecked;
  });
}

function bindEvents() {
  els.matchBtn.addEventListener('click', () => runAction(autoMatch));
  els.convertBtn.addEventListener('click', () => runAction(convert));
  els.selectAllBtn.addEventListener('click', selectAllAnimations);
  bindDesktopDialogs();
}

function showDesktopButton(button) {
  if (button) button.hidden = false;
}

function bindDesktopDialogs() {
  if (!window.desktop?.isDesktop) return;

  showDesktopButton(els.modelBrowseBtn);
  showDesktopButton(els.animationBrowseBtn);
  showDesktopButton(els.outputBrowseBtn);

  els.modelBrowseBtn.addEventListener('click', async (event) => {
    event.preventDefault();
    const filePath = await window.desktop.openModel();
    if (filePath) els.modelPath.value = filePath;
  });

  els.animationBrowseBtn.addEventListener('click', async (event) => {
    event.preventDefault();
    const filePath = await window.desktop.openAnimation();
    if (filePath) els.animationPath.value = filePath;
  });

  els.outputBrowseBtn.addEventListener('click', async (event) => {
    event.preventDefault();
    const suggestedPath = els.outputPath.value.trim() || els.modelPath.value.trim();
    const filePath = await window.desktop.saveOutput(suggestedPath);
    if (filePath) els.outputPath.value = filePath;
  });
}

async function runAction(fn) {
  setButtons(false);
  try {
    await fn();
  } catch (error) {
    setStatus(error.message, true);
    setResult(error.stack || error.message);
  } finally {
    setButtons(true);
  }
}

function setButtons(enabled) {
  for (const button of [els.matchBtn, els.convertBtn, els.selectAllBtn]) {
    button.disabled = !enabled;
  }
}

bindEvents();
loadDefaults().catch((error) => {
  setStatus(error.message, true);
});
