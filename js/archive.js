(()=>{const v=document.getElementById("arSide"),g=document.getElementById("arMain");if(!v||!g)return;const h=s=>String(s).replace(/[&<>"]/g,e=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"})[e]),o=(s,e)=>`<span class="t-en">${h(s)}</span><span class="t-zh">${h(e)}</span>`,w=[...ARCHIVE_ITEMS].sort((s,e)=>s.date<e.date?1:s.date>e.date?-1:0).reverse(),E=s=>w.filter(e=>e.path===s||e.path.startsWith(s+"/")),y=s=>s.href||`archive/${s.slug}.html`,$={};(function s(e,n,a){e.forEach(r=>{const l=n?`${n}/${r.id}`:r.id;$[l]={...r,path:l,trail:[...a,r]},r.children&&s(r.children,l,[...a,r])})})(ARCHIVE_TREE,"",[]);const f=new Set;let _="";function S(s,e,n){return`<ul class="ar-tree ar-tree--${n}">`+s.map(a=>{const r=e?`${e}/${a.id}`:a.id,l=a.children&&a.children.length,t=E(r).length,p=f.has(r);return`<li class="${p?"is-open":""}">
        <button type="button" class="ar-node${_===r?" is-current":""}${t?"":" is-empty"}" data-path="${r}" ${l?`aria-expanded="${p}"`:""}>
          ${l?'<span class="ar-node__caret" aria-hidden="true">›</span>':""}
          <span class="ar-node__label">${o(a.en,a.zh)}</span>
          <span class="ar-node__count">${t||""}</span>
        </button>
        ${l?S(a.children,r,n+1):""}
      </li>`}).join("")+"</ul>"}const z=s=>'<ul class="posts ar-list">'+[...s].sort((e,n)=>e.order&&n.order?e.order-n.order:0).map(e=>`
    <li><a href="${h(y(e))}"><span class="posts__date">${e.order?String(e.order).padStart(2,"0"):o(e.month.en,e.month.zh)}</span><span class="posts__title">${h(e.title)}</span><span class="posts__arrow">→</span></a></li>`).join("")+"</ul>",j=typeof ARCHIVE_SECTIONS!="undefined"?ARCHIVE_SECTIONS:{},m=s=>String(s).padStart(2,"0"),T=s=>`
    <a class="bcard" href="${h(y(s))}">
      <span class="bcard__img">${s.cover?`<img src="${h(s.cover)}" alt="" loading="lazy" />`:""}</span>
      <span class="bcard__body">
        <span class="bcard__meta">${o(s.month.en,s.month.zh)}</span>
        <span class="bcard__title">${h(s.title)}</span>
        ${s.excerpt?`<span class="bcard__excerpt">${o(s.excerpt.en,s.excerpt.zh||s.excerpt.en)}</span>`:""}
      </span>
      <span class="bcard__arrow" aria-hidden="true">↗</span>
    </a>`,x=s=>`
    <div class="bcard bcard--slot" aria-hidden="true">
      <span class="bcard__img"><span class="bcard__num">${m(s)}</span></span>
      <span class="bcard__body">
        <span class="bcard__meta">${o("coming soon","即将更新")}</span>
        <span class="slot-line"></span><span class="slot-line slot-line--desc slot-line--short"></span>
      </span>
    </div>`,H=(s,e)=>`
    <a class="ncard" href="${h(y(s))}">
      <span class="ncard__num">${m(e)}</span>
      <span class="ncard__body">
        <span class="ncard__meta">${o(s.month.en,s.month.zh)}</span>
        <span class="ncard__title">${h(s.title)}</span>
        ${s.excerpt?`<span class="ncard__excerpt">${o(s.excerpt.en,s.excerpt.zh||s.excerpt.en)}</span>`:""}
        <span class="ncard__more">${o("read","阅读")} <i aria-hidden="true">→</i></span>
      </span>
    </a>`,R=s=>`
    <div class="ncard ncard--slot" aria-hidden="true">
      <span class="ncard__num">${m(s)}</span>
      <span class="ncard__body">
        <span class="ncard__meta">${o("coming soon","即将更新")}</span>
        <span class="slot-line"></span><span class="slot-line slot-line--desc"></span><span class="slot-line slot-line--desc slot-line--short"></span>
      </span>
    </div>`;function L(s,e){const n=s.style!=="cards",a=s.perSection||4,r=s.sections.map((t,p)=>`<a href="#sec-${t.id}" class="ar-toc__item" data-sec="${t.id}"><b class="ar-toc__n">${m(p+1)}</b>${o(t.en,t.zh)}</a>`).join(""),l=s.sections.map((t,p)=>{const u=e.filter(c=>c.section===t.id).sort((c,i)=>c.date<i.date?-1:c.date>i.date?1:0),d=new Array(Math.max(a,u.length)).fill(null);u.filter(c=>c.slot).forEach(c=>{const i=c.slot-1;i>=d.length&&(d.length=i+1),d[i]||(d[i]=c)}),u.filter(c=>!d.includes(c)).forEach(c=>{let i=d.indexOf(null);i<0&&(i=d.length),d[i]=c});for(let c=0;c<d.length;c++)d[c]===void 0&&(d[c]=null);const A=d.map((c,i)=>c?n?H(c,i+1):T(c):n?R(i+1):x(i+1));return`<section class="ar-sec" id="sec-${t.id}">
        <header class="ar-sec__head">
          <span class="ar-sec__num">${m(p+1)}</span>
          <h3 class="ar-sec__title">${o(t.en,t.zh)}</h3>
          <span class="ar-sec__count">${u.length} / ${a}</span>
          ${t.note?`<p class="ar-sec__note">${o(t.note.en,t.note.zh||t.note.en)}</p>`:""}
        </header>
        <div class="ar-sec__grid${n?" ar-sec__grid--notes":""}">${A.join("")}</div>
      </section>`}).join("");return`<nav class="ar-toc" aria-label="sections">${r}</nav>${l}`}const M=()=>`<p class="pj-empty ar-empty">${o("nothing here yet — stay tuned.","这里暂时还空着，敬请期待")}</p>`;function k(){const s=$[_],e=s.trail.map((r,l)=>{const t=s.trail.slice(0,l+1).map(p=>p.id).join("/");return l===s.trail.length-1?`<span>${o(r.en,r.zh)}</span>`:`<a href="#${t}">${o(r.en,r.zh)}</a>`}).join("<span>/</span>"),n=E(_);let a="";return j[_]?a=L(j[_],n):n.length?!s.children||!s.children.length?a=z(n):a=Object.values($).filter(l=>l.path.startsWith(_+"/")&&!(l.children&&l.children.length)).map(l=>{const t=E(l.path);if(!t.length)return"";const p=l.trail.slice(s.trail.length);return`<section class="ar-group">
          <h3 class="ar-group__title"><a href="#${l.path}">${p.map(u=>o(u.en,u.zh)).join(" · ")}</a><span class="pj-group__count">${t.length}</span></h3>
          ${z(t)}
        </section>`}).join(""):a=M(),`<p class="ar-crumb">${e}</p>
      <h2 class="ar-title">${o(s.en,s.zh)} <span class="pj-group__count">${n.length||""}</span></h2>
      ${a}`}function C(){v.innerHTML=S(ARCHIVE_TREE,"",0),g.innerHTML=k()}function I(s){f.clear();const e=s.split("/");for(let n=1;n<=e.length;n++)f.add(e.slice(0,n).join("/"))}function b(s,e){$[s]||(s="ug"),_=s,I(s),e&&location.hash.slice(1)!==s&&history.pushState(null,"","#"+s),C()}v.addEventListener("click",s=>{const e=s.target.closest(".ar-node");if(!e)return;const n=e.dataset.path,a=$[n];_===n&&a.children&&a.children.length?(f.has(n)?f.delete(n):I(n),C()):b(n,!0),window.innerWidth<=820&&g.scrollIntoView({behavior:"smooth",block:"start"})}),g.addEventListener("click",s=>{const e=s.target.closest(".ar-toc__item");if(e){s.preventDefault();const a=document.getElementById("sec-"+e.dataset.sec);a&&window.scrollTo({top:a.getBoundingClientRect().top+scrollY-96,behavior:"smooth"});return}const n=s.target.closest('a[href^="#"]');n&&(s.preventDefault(),b(n.getAttribute("href").slice(1),!0))}),window.addEventListener("popstate",()=>b(decodeURIComponent(location.hash.slice(1))||"ug",!1)),b(decodeURIComponent(location.hash.slice(1))||"ug",!1)})();
