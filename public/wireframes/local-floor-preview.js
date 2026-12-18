// Render the two DC boards when opened directly from the local project.
(() => {

  const root = document.querySelector('x-dc');
  const logic = document.querySelector('script[data-dc-script]');
  if (!root || !logic || !root.querySelector('sc-for')) return;
  const template = root.cloneNode(true);
  template.querySelector('helmet').remove();
  const resolve = (key, scope) => key.split('.').reduce((obj, k) => obj?.[k], scope);
  const interpolate = (str, scope) => str.replace(/{{\s*([\w.]+)\s*}}/g, (_, key) => resolve(key, scope) ?? '');
  const handlers = new WeakMap();
  function expand(node, scope) {
    if (node.nodeType === 3) return [document.createTextNode(interpolate(node.data, scope))];
    if (node.nodeType !== 1) return [];
    const branch = key => resolve(node.getAttribute(key).slice(2,-2).trim(), scope);
    const children = context => Array.from(node.childNodes).flatMap(n => expand(n, context));
    if (node.localName === 'sc-if') return branch('value') ? children(scope) : [];
    if (node.localName === 'sc-for') return (branch('list') || []).flatMap(value => children({...scope,[node.getAttribute('as')]:value}));
    const copy = node.cloneNode(false);
    for (const attr of node.attributes) {
      if (attr.name.startsWith('on')) {
        copy.removeAttribute(attr.name);
        const events = handlers.get(copy) || {};
        events[attr.name.slice(2)] = branch(attr.name);
        handlers.set(copy,events);
      } else copy.setAttribute(attr.name, interpolate(attr.value,scope));
    }
    copy.append(...children(scope)); return [copy];
  }
  function sync(parent, fresh) {
    fresh.forEach((next,index) => {
      let el=parent.childNodes[index];
      if (!el || el.nodeName!==next.nodeName) {
        const replacement=next.cloneNode(false);
        if (el) el.replaceWith(replacement); else parent.append(replacement);
        el=replacement;
      }
      if(el.nodeType===3){if(el.data!==next.data)el.data=next.data;return;}
      for(const attr of [...el.attributes]) if(!next.hasAttribute(attr.name) && !['data-floor-zoomed','data-floor-panning'].includes(attr.name))el.removeAttribute(attr.name);
      for(const attr of next.attributes) if(el.getAttribute(attr.name)!==attr.value)el.setAttribute(attr.name,attr.value);
      for(const [type,handler] of Object.entries(handlers.get(next)||{}))el[type==='change' && el.matches('input,textarea') ? 'oninput' : 'on'+type]=handler;
      if(el.matches('input,textarea') && next.hasAttribute('value') && el.value!==next.getAttribute('value')) el.value=next.getAttribute('value');
      sync(el,[...next.childNodes]);
    });
    while(parent.childNodes.length>fresh.length)parent.lastChild.remove();
  }
  const styles=root.querySelector('helmet');document.head.append(...styles.children);
  const boot=document.createElement('script');
  window.mountLocalFloor = Logic => {
    const logic=new Logic({});
    logic.setState=patch=>{
      Object.assign(logic.state,typeof patch==='function'?patch(logic.state):patch);
      render();
    };
    function render(){const scope=logic.renderVals();sync(root,[...template.childNodes].flatMap(n=>expand(n,scope)));}
    root.replaceChildren();render();
  };
  boot.textContent='(()=>{class DCLogic {}\n'+logic.textContent+'\nwindow.mountLocalFloor(Component);})();';
  document.body.append(boot);delete window.mountLocalFloor;
})();
