/* Transfer an existing browser archive to the current account only on an explicit request. */
(() => {
  'use strict';
  let generation = 0;
  const region = () => document.getElementById('cloud-adopt');

  function clear() {
    ++generation;
    const panel = region();
    if (panel) { panel.replaceChildren(); panel.hidden = true; }
  }

  function element(tag, text) {
    const node = document.createElement(tag);
    node.textContent = text;
    return node;
  }

  function refresh({ userId, pushNew, onSaved }) {
    clear();
    const panel = region(), archive = window.ParkBackup;
    if (!panel || !archive || !userId) return;
    const revision = generation;
    const details = document.createElement('details');
    details.append(element('summary','将本机已有档案存入账号'));
    const help = element('p','如果以前在这台电脑上访客填报，可选择自己负责的园区，将本机档案复制到当前账号。');
    const label = element('label','本机园区及期间');
    const picker = document.createElement('select');
    picker.id = 'cloud-adopt-scope';
    label.htmlFor = picker.id;
    const submit = element('button','将所选档案存入当前账号');
    submit.type = 'button';
    submit.id = 'cloud-adopt-submit';
    submit.disabled = true;
    const feedback = element('p','');
    feedback.setAttribute('role','status');
    let entries = [], busy = false;
    function load() {
      if (!details.open || busy || revision !== generation) return;
      try {
        entries = archive.listScopes();
        picker.replaceChildren(new Option('选择本机园区和期间',''));
        entries.forEach((scope,i) => picker.add(new Option(scope.park+' · '+scope.period,String(i))));
        picker.disabled = !entries.length;
        submit.disabled = true;
        feedback.textContent = entries.length ? '' : '本浏览器没有已保存的访客档案。';
      } catch {
        picker.disabled = true; submit.disabled = true;
        feedback.textContent = '无法读取本机档案，请检查浏览器存储设置。';
      }
    }
    details.addEventListener('toggle',load);
    picker.addEventListener('change',() => {
      submit.disabled = busy || !picker.value;
      feedback.textContent = '';
    });
    submit.addEventListener('click',async () => {
      if (busy || !picker.value || revision !== generation) return;
      const scope = entries[Number(picker.value)];
      if (!scope) return;
      busy = true; picker.disabled = true; submit.disabled = true;
      feedback.textContent = '正在校验并保存所选档案…';
      try {
        const bundle = await archive.create(scope);
        if (revision !== generation) return;
        await pushNew(bundle);
        if (revision !== generation) return;
        feedback.textContent = '档案已保存。可从云端档案列表打开，其他设备登录同一账号即可续填。';
        await onSaved();
      } catch (error) {
        if (revision !== generation) return;
        feedback.textContent = error.status === 409
          ? '账号中已存在这个园区及期间。请在云端档案列表打开已有版本；本机原档案仍可查阅。'
          : '本次保存未完成。'+(error.message || '请检查网络连接后重试。');
      } finally {
        if (revision === generation) { busy = false; picker.disabled = false; submit.disabled = !picker.value; }
      }
    });
    details.append(help,label,picker,submit,feedback);
    panel.append(details);
    panel.hidden = false;
  }
  window.ParkCloudAdopt = {refresh,clear};
})();
