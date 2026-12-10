(()=>{const E=document.getElementById("arSide"),g=document.getElementById("arMain");if(!E||!g)return;const u=s=>String(s).replace(/[&<>"]/g,e=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"})[e]),l=(s,e)=>`<span class="t-en">${u(s)}</span><span class="t-zh">${u(e)}</span>`,v=s=>typeof ARCHIVE_TITLE_ZH!="undefined"&&ARCHIVE_TITLE_ZH[s.slug]||s.titleZh||s.title,H=[...ARCHIVE_ITEMS].sort((s,e)=>s.date<e.date?1:s.date>e.date?-1:0).reverse(),y=s=>H.filter(e=>e.path===s||e.path.startsWith(s+"/")),I=s=>s.href||`archive/${s.slug}.html`,$={};(function s(e,n,a){e.forEach(r=>{const o=n?`${n}/${r.id}`:r.id;$[o]={...r,path:o,trail:[...a,r]},r.children&&s(r.children,o,[...a,r])})})(ARCHIVE_TREE,"",[]);const f=new Set;let h="";function z(s,e,n){return`<ul class="ar-tree ar-tree--${n}">`+s.map(a=>{const r=e?`${e}/${a.id}`:a.id,o=a.children&&a.children.length,t=y(r).length,p=f.has(r);return`<li class="${p?"is-open":""}">
        <button type="button" class="ar-node${h===r?" is-current":""}${t?"":" is-empty"}" data-path="${r}" ${o?`aria-expanded="${p}"`:""}>
          ${o?'<span class="ar-node__caret" aria-hidden="true">›</span>':""}
          <span class="ar-node__label">${l(a.en,a.zh)}</span>
          <span class="ar-node__count">${t||""}</span>
        </button>
        ${o?z(a.children,r,n+1):""}
      </li>`}).join("")+"</ul>"}const C=s=>'<ul class="posts ar-list">'+[...s].sort((e,n)=>e.order&&n.order?e.order-n.order:0).map(e=>`
    <li><a href="${u(I(e))}"><span class="posts__date">${e.order?String(e.order).padStart(2,"0"):l(e.month.en,e.month.zh)}</span><span class="posts__title">${l(e.title,v(e))}</span><span class="posts__arrow">→</span></a></li>`).join("")+"</ul>",S=typeof ARCHIVE_SECTIONS!="undefined"?ARCHIVE_SECTIONS:{},m=s=>String(s).padStart(2,"0"),w=s=>`
    <a class="bcard" href="${u(I(s))}">
      <span class="bcard__img">${s.cover?`<img src="${u(s.cover)}" alt="" loading="lazy" />`:""}</span>
      <span class="bcard__body">
        <span class="bcard__meta">${l(s.month.en,s.month.zh)}</span>
        <span class="bcard__title">${l(s.title,v(s))}</span>
        ${s.excerpt?`<span class="bcard__excerpt">${l(s.excerpt.en,s.excerpt.zh||s.excerpt.en)}</span>`:""}
      </span>
      <span class="bcard__arrow" aria-hidden="true">↗</span>
    </a>`,R=s=>`
    <div class="bcard bcard--slot" aria-hidden="true">
      <span class="bcard__img"><span class="bcard__num">${m(s)}</span></span>
      <span class="bcard__body">
        <span class="bcard__meta">${l("coming soon","即将更新")}</span>
        <span class="slot-line"></span><span class="slot-line slot-line--desc slot-line--short"></span>
      </span>
    </div>`,x=(s,e)=>`
    <a class="ncard" href="${u(I(s))}">
      <span class="ncard__num">${m(e)}</span>
      <span class="ncard__body">
        <span class="ncard__meta">${l(s.month.en,s.month.zh)}</span>
        <span class="ncard__title">${l(s.title,v(s))}</span>
        ${s.excerpt?`<span class="ncard__excerpt">${l(s.excerpt.en,s.excerpt.zh||s.excerpt.en)}</span>`:""}
        <span class="ncard__more">${l("read","阅读")} <i aria-hidden="true">→</i></span>
      </span>
    </a>`,L=s=>`
    <div class="ncard ncard--slot" aria-hidden="true">
      <span class="ncard__num">${m(s)}</span>
      <span class="ncard__body">
        <span class="ncard__meta">${l("coming soon","即将更新")}</span>
        <span class="slot-line"></span><span class="slot-line slot-line--desc"></span><span class="slot-line slot-line--desc slot-line--short"></span>
      </span>
    </div>`;function A(s,e){const n=s.style!=="cards",a=s.perSection||4,r=s.sections.map((t,p)=>`<a href="#sec-${t.id}" class="ar-toc__item" data-sec="${t.id}"><b class="ar-toc__n">${m(p+1)}</b>${l(t.en,t.zh)}</a>`).join(""),o=s.sections.map((t,p)=>{const _=e.filter(c=>c.section===t.id).sort((c,i)=>c.date<i.date?-1:c.date>i.date?1:0),d=new Array(Math.max(a,_.length)).fill(null);_.filter(c=>c.slot).forEach(c=>{const i=c.slot-1;i>=d.length&&(d.length=i+1),d[i]||(d[i]=c)}),_.filter(c=>!d.includes(c)).forEach(c=>{let i=d.indexOf(null);i<0&&(i=d.length),d[i]=c});for(let c=0;c<d.length;c++)d[c]===void 0&&(d[c]=null);const k=d.map((c,i)=>c?n?x(c,i+1):w(c):n?L(i+1):R(i+1));return`<section class="ar-sec" id="sec-${t.id}">
        <header class="ar-sec__head">
          <span class="ar-sec__num">${m(p+1)}</span>
          <h3 class="ar-sec__title">${l(t.en,t.zh)}</h3>
          <span class="ar-sec__count">${_.length} / ${a}</span>
          ${t.note?`<p class="ar-sec__note">${l(t.note.en,t.note.zh||t.note.en)}</p>`:""}
        </header>
        <div class="ar-sec__grid${n?" ar-sec__grid--notes":""}">${k.join("")}</div>
      </section>`}).join("");return`<nav class="ar-toc" aria-label="sections">${r}</nav>${o}`}const M=()=>`<p class="pj-empty ar-empty">${l("nothing here yet — stay tuned.","这里暂时还空着，敬请期待")}</p>`;function V(){const s=$[h],e=s.trail.map((r,o)=>{const t=s.trail.slice(0,o+1).map(p=>p.id).join("/");return o===s.trail.length-1?`<span>${l(r.en,r.zh)}</span>`:`<a href="#${t}">${l(r.en,r.zh)}</a>`}).join("<span>/</span>"),n=y(h);let a="";return S[h]?a=A(S[h],n):n.length?!s.children||!s.children.length?a=C(n):a=Object.values($).filter(o=>o.path.startsWith(h+"/")&&!(o.children&&o.children.length)).map(o=>{const t=y(o.path);if(!t.length)return"";const p=o.trail.slice(s.trail.length);return`<section class="ar-group">
          <h3 class="ar-group__title"><a href="#${o.path}">${p.map(_=>l(_.en,_.zh)).join(" · ")}</a><span class="pj-group__count">${t.length}</span></h3>
          ${C(t)}
        </section>`}).join(""):a=M(),`<p class="ar-crumb">${e}</p>
      <h2 class="ar-title">${l(s.en,s.zh)} <span class="pj-group__count">${n.length||""}</span></h2>
      ${a}`}function T(){E.innerHTML=z(ARCHIVE_TREE,"",0),g.innerHTML=V()}function j(s){f.clear();const e=s.split("/");for(let n=1;n<=e.length;n++)f.add(e.slice(0,n).join("/"))}function b(s,e){$[s]||(s="ug"),h=s,j(s),e&&location.hash.slice(1)!==s&&history.pushState(null,"","#"+s),T()}E.addEventListener("click",s=>{const e=s.target.closest(".ar-node");if(!e)return;const n=e.dataset.path,a=$[n];h===n&&a.children&&a.children.length?(f.has(n)?f.delete(n):j(n),T()):b(n,!0),window.innerWidth<=820&&g.scrollIntoView({behavior:"smooth",block:"start"})}),g.addEventListener("click",s=>{const e=s.target.closest(".ar-toc__item");if(e){s.preventDefault();const a=document.getElementById("sec-"+e.dataset.sec);a&&window.scrollTo({top:a.getBoundingClientRect().top+scrollY-96,behavior:"smooth"});return}const n=s.target.closest('a[href^="#"]');n&&(s.preventDefault(),b(n.getAttribute("href").slice(1),!0))}),window.addEventListener("popstate",()=>b(decodeURIComponent(location.hash.slice(1))||"ug",!1)),b(decodeURIComponent(location.hash.slice(1))||"ug",!1)})();
