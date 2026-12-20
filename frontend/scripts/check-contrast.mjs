// WCAG 2.1 contrast for the token pairs the restyle actually uses.
const themes = {
  'bsocial-dark': { bg:'#07060d', surface:'#12101c', surface2:'#191625', text:'#f5f3ff', muted:'#a49dba', primaryText:'#bda6ff', fill:'#7c3aed', fillText:'#ffffff', danger:'#ff5c72', success:'#34d399', accent:'#ff7a2f' },
  'bsocial-light': { bg:'#f6f4fb', surface:'#ffffff', surface2:'#f3eefb', text:'#16111f', muted:'#585070', primaryText:'#5a25e0', fill:'#5a25e0', fillText:'#ffffff', danger:'#c92a3f', success:'#0a6b46', accent:'#b93c0a' },
  midnight: { bg:'#04070f', surface:'#0a1222', surface2:'#101a2e', text:'#eaf1ff', muted:'#94a6c6', primaryText:'#9dc0ff', fill:'#2f5fe0', fillText:'#ffffff', danger:'#ff6b8a', success:'#4ade80', accent:'#6ee7ff' },
  ember: { bg:'#0d0705', surface:'#1a0e0a', surface2:'#23130d', text:'#fff4ec', muted:'#c2a292', primaryText:'#ffb98f', fill:'#c9451a', fillText:'#ffffff', danger:'#ff5c5c', success:'#4ade80', accent:'#ffc14d' },
};
const lum = (hex) => {
  const n = hex.replace('#','');
  const [r,g,b] = [0,2,4].map(i => parseInt(n.slice(i,i+2),16)/255).map(v => v <= 0.03928 ? v/12.92 : ((v+0.055)/1.055)**2.4);
  return 0.2126*r + 0.7152*g + 0.0722*b;
};
const ratio = (a,b) => { const [x,y] = [lum(a), lum(b)].sort((p,q)=>q-p); return (x+0.05)/(y+0.05); };
const pairs = [
  ['body text on bg', 'text','bg', 4.5],
  ['body text on surface', 'text','surface', 4.5],
  ['body text on surface-2', 'text','surface2', 4.5],
  ['muted meta on bg', 'muted','bg', 4.5],
  ['muted meta on surface', 'muted','surface', 4.5],
  ['muted meta on surface-2', 'muted','surface2', 4.5],
  ['link / primary text on surface', 'primaryText','surface', 4.5],
  ['link / primary text on surface-2', 'primaryText','surface2', 4.5],
  ['button label on fill', 'fillText','fill', 4.5],
  ['danger on surface', 'danger','surface', 4.5],
  ['success on surface', 'success','surface', 4.5],
  ['accent on surface', 'accent','surface', 4.5],
];
let fails = 0;
for (const [name, t] of Object.entries(themes)) {
  console.log(`\n== ${name}`);
  for (const [label, fg, bg, min] of pairs) {
    const r = ratio(t[fg], t[bg]);
    const ok = r >= min;
    if (!ok) fails++;
    console.log(`${ok ? 'PASS' : 'FAIL'} ${r.toFixed(2).padStart(6)}:1  ${label}`);
  }
}
console.log(`\n${fails === 0 ? 'all pairs pass WCAG AA (4.5:1)' : fails + ' pair(s) below AA'}`);
process.exit(fails === 0 ? 0 : 1);
