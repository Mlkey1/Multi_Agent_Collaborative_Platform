(() => {
  const dictionary = globalThis.UI_TRANSLATIONS || {};
  const bindings = new Set();
  const byElement = new WeakMap();
  const machine = {
    ok:['成功','Succeeded'], failed:['失败','Failed'], denied:['已拒绝','Denied'], approval_required:['等待审批','Approval required'],
    cached:['复用结果','Cached result'], blocked_repeat:['已拦截重复请求','Repeated request blocked'],
    pending:['待审核','Pending'], approved:['已审核','Approved'], rejected:['已拒绝','Rejected'],
  };
  let language = 'zh';
  try { if (localStorage.getItem('workspace-ui-language') === 'en') language = 'en'; } catch { /* Preference storage is optional. */ }
  function ui(key, params = []) { return {uiKey:String(key), params}; }
  function resolve(value) {
    if (typeof value === 'function') return resolve(value());
    if (value && typeof value === 'object' && 'uiKey' in value) return format(value.uiKey, value.params);
    return value === undefined || value === null ? '' : String(value);
  }
  function format(key, params) {
    const template = machine[key] ? machine[key][language === 'en' ? 1 : 0] : language === 'en' ? dictionary[key] || key : key;
    return template.replace(/\{(\d+)\}/g, (match, index) => Number(index) < params.length ? resolve(params[Number(index)]) : match);
  }
  const patterns = Object.keys(dictionary).filter(key=>/\{\d+\}/.test(key)&&/[\u3400-\u9fff]/.test(key)).map(key=>({
    key, pattern:new RegExp('^'+key.split(/\{\d+\}/).map(s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('([\\s\\S]*?)')+'$'),
  }));
  function uiMessage(value) {
    if (value && typeof value === 'object' && 'uiKey' in value) return value;
    const text = String(value ?? '');
    if (dictionary[text] || machine[text]) return ui(text);
    for (const {key,pattern} of patterns) { const match=text.match(pattern); if(match)return ui(key,match.slice(1)); }
    return ui(text);
  }
  function write(element, property, value) {
    if (property === 'textContent' || property === 'placeholder') element[property] = value;
    else element.setAttribute(property,value);
  }
  function setUI(element, property, value) {
    let fields=byElement.get(element);
    if(!fields){fields=new Map();byElement.set(element,fields);}
    const previous=fields.get(property);if(previous)bindings.delete(previous);
    if(value && typeof value==='object' && 'uiKey' in value) {
      const binding={element,property,value};fields.set(property,binding);bindings.add(binding);
    } else fields.delete(property);
    const result=resolve(value);write(element,property,result);return result;
  }
  function apply() {
    document.documentElement.lang=language==='en'?'en':'zh-CN';
    const selector=document.getElementById('ui-language');if(selector)selector.value=language;
    for(const binding of bindings) {
      if(binding.element.isConnected===false){bindings.delete(binding);continue;}
      write(binding.element,binding.property,resolve(binding.value));
    }
  }
  function setLanguage(value) {
    language=value==='en'?'en':'zh';
    try{localStorage.setItem('workspace-ui-language',language);}catch { /* Still works without storage. */ }
    apply();
  }
  globalThis.UI={ui,setUI,uiMessage,setLanguage,apply,get language(){return language;},get locale(){return language==='en'?'en-US':'zh-CN';}};
  for(const element of document.querySelectorAll('[data-ui-key]'))setUI(element,'textContent',ui(element.getAttribute('data-ui-key')));
  for(const property of ['placeholder','aria-label','title'])for(const element of document.querySelectorAll(`[data-ui-${property}]`))setUI(element,property,ui(element.getAttribute(`data-ui-${property}`)));
  const selector=document.getElementById('ui-language');if(selector)selector.addEventListener('change',()=>setLanguage(selector.value));
  apply();
})();
