'use strict';
/* 사용자 계산식: a, b, c … 와 + - * / ( ) min max avg abs 만 허용. eval을 쓰지 않는다. */
function compile(text) {
  const src = String(text || '');
  const tok = src.match(/\d+(?:\.\d+)?|[a-z]+|[-+*/(),]|\S/gi) || [];
  let i = 0;
  const peek = () => tok[i];
  const eat = (t) => { if (tok[i] !== t) throw new Error("'" + t + "' 자리에 문제가 있습니다"); i++; };
  const FN = { min: Math.min, max: Math.max, abs: (x) => Math.abs(x), avg: (...v) => v.reduce((s, x) => s + x, 0) / v.length };
  function atom() {
    const t = tok[i++];
    if (t === undefined) throw new Error('계산식이 끝나지 않았습니다');
    if (t === '(') { const e = sum(); eat(')'); return e; }
    if (t === '-') { const e = atom(); return (v) => -e(v); }
    if (/^\d/.test(t)) { const n = Number(t); return () => n; }
    const name = t.toLowerCase();
    if (Object.hasOwn(FN, name)) {
      eat('(');
      const args = [sum()];
      while (peek() === ',') { i++; args.push(sum()); }
      eat(')');
      return (v) => FN[name](...args.map((f) => f(v)));
    }
    if (/^[a-h]$/.test(name)) {
      const k = name.charCodeAt(0) - 97;
      return (v) => { if (v[k] == null) throw new Error('입력 ' + name + '이(가) 없습니다'); return v[k]; };
    }
    throw new Error("알 수 없는 글자: '" + t + "'");
  }
  function mul() { let l = atom(); while (peek() === '*' || peek() === '/') { const op = tok[i++], a = l, b = atom(); l = op === '*' ? (v) => a(v) * b(v) : (v) => a(v) / b(v); } return l; }
  function sum() { let l = mul(); while (peek() === '+' || peek() === '-') { const op = tok[i++], a = l, b = mul(); l = op === '+' ? (v) => a(v) + b(v) : (v) => a(v) - b(v); } return l; }
  const f = sum();
  if (i < tok.length) throw new Error("'" + tok[i] + "' 자리에 문제가 있습니다");
  return f;
}

/* 입력 하나라도 없으면 null -> 팬은 폴백으로 간다 (낮은 값으로 속이지 않는다) */
function mix(mixer, read) {
  const v = mixer.inputs.map(read);
  if (!v.length || v.some((x) => typeof x !== 'number' || !Number.isFinite(x))) return null;
  let r;
  switch (mixer.fn) {
    case 'max': r = Math.max(...v); break;
    case 'min': r = Math.min(...v); break;
    case 'avg': r = v.reduce((s, x) => s + x, 0) / v.length; break;
    case 'diff': r = v.length > 1 ? v[0] - v[1] : null; break;
    case 'formula': try { r = compile(mixer.formula)(v); } catch (_) { r = null; } break;
    default: r = null;
  }
  return typeof r === 'number' && Number.isFinite(r) ? r : null;
}
module.exports = { compile, mix };
