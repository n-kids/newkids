/* Read-only publication renderer; drafts are accepted only from same-origin parent previews. */
(() => {
 'use strict';
 if (window.NKPageDesign) return;
 const base = new URL('.', document.currentScript.src);
 const rawRelative = location.pathname.startsWith(base.pathname) ? location.pathname.slice(base.pathname.length) : null;
 if (rawRelative === null || rawRelative.includes('/')) return;
 const slug = rawRelative.replace(/\.html$/i, '');
 if (slug === 'admin') {
  const add = () => { const side=document.querySelector('.sidebar'); if(side && !document.getElementById('nk-page-editor-link')){const a=document.createElement('a');a.id='nk-page-editor-link';a.className='nav-item';a.href=new URL('page-editor',base).href;a.textContent='페이지 편집';side.appendChild(a);} };
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',add,{once:true});else add();
  return;
 }
 const supported=['','index','notice','child','program','page','order','proposal','app-install'];
 if(!supported.includes(slug))return;
 const isMain=slug===''||slug==='index';
 const preview=window.parent!==window && new URLSearchParams(location.search).get('nkpreview')==='1';
 const selectors={'quick-links':'#quick-links',events:'#events',curriculum:'#curriculum',contact:'#contact'};
 let client=null, current=null, shared=null, ticket=0, observer=null;
 const originalText=new WeakMap();
 const num=(v,f,min,max)=>v!==''&&v!==null&&v!==undefined&&Number.isFinite(Number(v))?Math.min(max,Math.max(min,Number(v))):f;
 const color=(v,f)=>/^#[0-9a-f]{6}$/i.test(String(v||''))?String(v):f;
 const optColor=v=>/^#[0-9a-f]{6}$/i.test(String(v||''))?String(v):'';
 /* 메인 교육 프로그램 미리보기 패널 동작 설정 → index.html(loadMobileHome)로 전달 */
 function publishEduPreviewConfig(sc){
  const s=sc||{};const count=Number(s.previewCount);
  const cfg={
   showPreview:s.showPreview!==false,
   defaultCode:/^[a-z0-9_-]+$/i.test(String(s.defaultCode||''))?String(s.defaultCode):'',
   previewCount:[2,4,6,8].includes(count)?count:4,
   quoteVisible:s.quoteVisible!==false,
   quoteText:String(s.quoteText||'').trim().slice(0,30),
   moreText:String(s.moreText||'').trim().slice(0,40)
  };
  const prev=window.__nkEduPreviewConfig;
  if(prev&&JSON.stringify(prev)===JSON.stringify(cfg))return;
  window.__nkEduPreviewConfig=cfg;
  try{window.dispatchEvent(new CustomEvent('nk-edu-preview-config',{detail:cfg}));}catch(_){}
 }
 const safeImg=v=>{const s=String(v||'').trim();if(!s||/^data:image\/(gif|svg\+xml)/i.test(s)||/via\.placeholder\.com/i.test(s))return '';return /^(https?:\/\/|\/|\.\/|data:image\/)/i.test(s)?s:'';};
 const cssUrl=v=>{const s=safeImg(v);if(!s)return '';return s.replace(/['"()\\\r\n{}<>]/g,'');};
 const toRgba=(hex,op)=>{const c=color(hex,'#1a3c6e').slice(1);const r=parseInt(c.slice(0,2),16),g=parseInt(c.slice(2,4),16),b=parseInt(c.slice(4,6),16);return `rgba(${r}, ${g}, ${b}, ${num(op,0.4,0,1)})`;};
 function hero(){return document.getElementById('view-hero')||document.getElementById('page-hero')||document.querySelector('.hero')||document.querySelector('.ai-hero');}
 function setText(el,value){if(!el||typeof value!=='string')return;if(!originalText.has(el))originalText.set(el,el.innerHTML);const text=value.replace(/<br\s*\/?>(\r?\n)?/gi,'\n');if(el.textContent!==text||el.querySelector('br'))el.textContent=text;}
 function setTextKeepSvg(el,value){
  if(!el||typeof value!=='string')return;
  const text=value.replace(/<br\s*\/?>(\r?\n)?/gi,'\n');
  const icon=el.querySelector(':scope > svg, :scope > .nk-hero-icon');
  if(icon){
   const labelSpan=el.querySelector(':scope > span:not(.nk-hero-icon)');
   if(labelSpan){if(labelSpan.textContent!==text)labelSpan.textContent=text;return;}
   const clone=icon.cloneNode(true);
   const sp=document.createElement('span');sp.textContent=text;
   el.replaceChildren(clone,sp);
   return;
  }
  setText(el,text);
 }
 function setLinkTextKeepIcon(el,value,arrowSuffix){
  if(!el||typeof value!=='string'||!value.trim())return;
  const icon=el.querySelector('[data-icon], .quick-sub-icon, .contact-icon');
  if(icon){
   const clone=icon.cloneNode(true);
   el.replaceChildren(clone,document.createTextNode(value.trim()));
  }else if(arrowSuffix){
   const arr=document.createElement('span');arr.setAttribute('aria-hidden','true');arr.textContent=' →';
   el.replaceChildren(document.createTextNode(value.trim()+' '),arr);
  }else setText(el,value.trim());
 }
 function apply(doc, common){
  if(!doc||typeof doc!=='object')return;
  current=doc;shared=common||{};
  const h=hero();if(!h)return;
  const h1=h.querySelector('h1, .hero-legacy-title'),p=h.querySelector('p');
  const useSiteCfg=isMain&&!preview&&!new URLSearchParams(location.search).has('nk_verify')&&window.__nkSiteConfig;
  const cfg=useSiteCfg?window.__nkSiteConfig:null;
  const resolvedTitle=doc.title||(cfg&&cfg.main_hero_title)||'';
  const resolvedDesc=doc.description||(cfg&&cfg.main_hero_desc)||'';
  if(isMain){setText(h1,resolvedTitle);setText(p,resolvedDesc);}
  else{setTextKeepSvg(h1,resolvedTitle);setText(p,resolvedDesc);}
  const settings=doc.inherit?{...(doc.hero||{}),...(shared.hero||{})}:{...(shared.hero||{}),...(doc.hero||{})};
  const dh=num(settings.desktopHeight,isMain?560:220,120,900),mh=num(settings.mobileHeight,isMain?440:180,100,700);
  const dp=num(settings.desktopPadding,40,0,160),mp=num(settings.mobilePadding,32,0,120);
  let bg=color(settings.background,'#f7f0e4'),tc=color(settings.titleColor,'#172451'),dc=color(settings.descriptionColor,'#545b6e');
  let bgCss=bg;
  const heroImg=cssUrl(settings.backgroundImage);
  const rawObjPos=String(settings.objectPosition||'').trim();
  const safeObjPos=/^(?:left|center|right|\d{1,3}%)(?:\s+(?:top|center|bottom|\d{1,3}%))?$/i.test(rawObjPos)?rawObjPos:'';
  if(heroImg){
   const rgba=toRgba(settings.overlayColor||'#1a3c6e',settings.overlayOpacity!==undefined?settings.overlayOpacity:0.4);
   bgCss=`linear-gradient(${rgba}, ${rgba}), url('${heroImg}') ${safeObjPos||'center'} / cover no-repeat`;
  }
  if(cfg&&!doc.hero?.background&&!heroImg){
   const extra=typeof window.parseNkHeroExtraStyle==='function'?window.parseNkHeroExtraStyle(cfg.popup_link):{};
   const hasImg=typeof window.isValidHeroImageUrl==='function'&&window.isValidHeroImageUrl(cfg.main_hero_image);
   const cBg=String(cfg.main_hero_bg_color||'').trim().toLowerCase();
   const cTc=String(cfg.main_hero_title_color||'').trim().toLowerCase();
   const cDc=String(cfg.main_hero_desc_color||'').trim().toLowerCase();
   const isLegacyV1=!hasImg&&!extra.nkHeroStyleV1&&(!cBg||cBg==='#1a3c6e')&&(!cTc||cTc==='#ffffff')&&(!cDc||cDc==='#ffffff');
   if(!isLegacyV1){
    bg=color(cBg,bg);tc=color(cTc,tc);dc=color(cDc,dc);bgCss=bg;
    const safeCfgImg=hasImg?cssUrl(cfg.main_hero_image):'';
    if(safeCfgImg&&typeof hexToRgba==='function'){
     const oc=cfg.main_hero_overlay_color||'#1a3c6e';
     const op=cfg.main_hero_overlay_opacity!==undefined?cfg.main_hero_overlay_opacity:0.4;
     const rgba=hexToRgba(oc,op);
     bgCss=`linear-gradient(${rgba}, ${rgba}), url('${safeCfgImg}') center / cover no-repeat`;
    }
   }
  }
  h.setAttribute('data-nk-published-hero','');
  h.classList.add('loaded');
  let style=document.getElementById('nk-published-design');if(!style){style=document.createElement('style');style.id='nk-published-design';document.head.appendChild(style);}
  const root='html body [data-nk-published-hero][data-nk-published-hero][data-nk-published-hero]';
  const alignCss=settings.heroAlign==='center'?`${root},${root} .hero-v2-text,${root} .container,${root} .container-wide{text-align:center!important;align-items:center!important}${root} .hero-v2-actions,${root} .hero-v2-tags{justify-content:center!important}`:settings.heroAlign==='left'?`${root},${root} .hero-v2-text,${root} .container,${root} .container-wide{text-align:left!important;align-items:flex-start!important}`:'';
  const scaleVal=num(settings.titleScale,100,70,150);
  const scaleCss=scaleVal!==100?`${root} h1{zoom:${(scaleVal/100).toFixed(2)}}`:'';
  const extraRules=[];
  const mobile=matchMedia('(max-width:768px)').matches;
  const devOv=(doc.deviceOverrides&&typeof doc.deviceOverrides==='object')?doc.deviceOverrides:{};
  const pcOv=(devOv.pc&&typeof devOv.pc==='object')?devOv.pc:{};
  const mobOv=(devOv.mobile&&typeof devOv.mobile==='object')?devOv.mobile:{};
  const pcVis=(pcOv.visibility&&typeof pcOv.visibility==='object')?pcOv.visibility:{};
  const mobVis=(mobOv.visibility&&typeof mobOv.visibility==='object')?mobOv.visibility:{};
  const activeVis=mobile?mobVis:pcVis;
  const pushDevRule=(dev,rule)=>{if(!rule)return;extraRules.push(dev==='pc'?`@media(min-width:769px){${rule}}`:`@media(max-width:768px){${rule}}`);};
  const layout={...(shared.layout||{}),...(doc.layout||{})};
  if(optColor(layout.primaryColor)){document.documentElement.style.setProperty('--primary-color',layout.primaryColor);document.documentElement.style.setProperty('--brand-navy',layout.primaryColor);extraRules.push(`html body.nk-subpage,html body.nk-home-m{--primary-color:${layout.primaryColor};--nk-navy:${layout.primaryColor}}html body .m-tabbar a[aria-current="page"]{color:${layout.primaryColor}!important}`);}
  if(optColor(layout.accentColor)){document.documentElement.style.setProperty('--accent-color',layout.accentColor);document.documentElement.style.setProperty('--brand-coral',layout.accentColor);extraRules.push(`html body.nk-subpage,html body.nk-home-m{--accent-color:${layout.accentColor}}`);}
  if(optColor(layout.pageBgColor))extraRules.push(`html body,html body.nk-home-m,html body.nk-subpage{background-color:${layout.pageBgColor}!important}`);
  if(optColor(layout.pageTextColor))extraRules.push(`html body,html body.nk-home-m,html body.nk-subpage{color:${layout.pageTextColor}!important}`);
  if(optColor(layout.headerBgColor))extraRules.push(`html body header,html body.nk-home-m header{background:${layout.headerBgColor}!important}@media(max-width:768px){html body header .nav-menu.active{background:${layout.headerBgColor}!important}}`);
  if(optColor(layout.headerTextColor))extraRules.push(`html body header .logo-text strong,html body header .logo-text small,html body header .nav-menu>li>a:not(.cta-menu),html body header .mobile-btn{color:${layout.headerTextColor}!important}`);
  if(optColor(layout.ctaBgColor))extraRules.push(`html body header .nav-menu a.cta-menu,html body header .nav-menu a[href="proposal"]{background:${layout.ctaBgColor}!important;border-color:${layout.ctaBgColor}!important;border-radius:999px;padding:6px 12px}`);
  if(optColor(layout.ctaTextColor))extraRules.push(`html body header .nav-menu a.cta-menu,html body header .nav-menu a[href="proposal"]{color:${layout.ctaTextColor}!important}`);
  if(optColor(layout.footerBgColor))extraRules.push(`html body footer,html body.nk-home-m footer,html body.nk-a footer{background:${layout.footerBgColor}!important}`);
  if(optColor(layout.footerTextColor))extraRules.push(`html body footer,html body.nk-home-m footer,html body.nk-a footer,html body footer p,html body footer span,html body footer a{color:${layout.footerTextColor}!important}`);
  function applyChromeText(){
   if(layout.logoTitle){const el=document.querySelector('header .logo-text strong');if(el)setText(el,layout.logoTitle);}
   if(layout.logoSub){const el=document.querySelector('header .logo-text small');if(el)setText(el,layout.logoSub);}
   if(layout.footerCopy){const el=document.querySelector('footer a[href*="admin"]');if(el)setText(el,layout.footerCopy);}
  }
  applyChromeText();

  if(isMain&&doc.mainSections){
   const ms=doc.mainSections;
   if(ms.quickLinks){
    const ql=ms.quickLinks;
    if(optColor(ql.bgColor))extraRules.push(`html body #quick-links{background:${ql.bgColor}!important}`);
    if(optColor(ql.appBgColor))extraRules.push(`html body #quick-links .app-banner,html body #m-home .m-app{background:${ql.appBgColor}!important}`);
    if(optColor(ql.appTextColor))extraRules.push(`html body #quick-links .app-banner,html body #quick-links .app-banner strong,html body #quick-links .app-banner span,html body #quick-links .app-banner small,html body #m-home .m-app,html body #m-home .m-app strong,html body #m-home .m-app small{color:${ql.appTextColor}!important}`);
    if(optColor(ql.refBgColor))extraRules.push(`html body #quick-links .quick-banner,html body #quick-links .quick-main,html body #m-quick-sec .m-quick a,html body #m-notice-sec .m-ref-callout{background:${ql.refBgColor}!important}`);
    if(optColor(ql.refTextColor))extraRules.push(`html body #quick-links .quick-banner,html body #quick-links .quick-banner strong,html body #quick-links .quick-banner small,html body #quick-links .quick-banner .quick-go,html body #quick-links .quick-subs .quick-sub,html body #m-quick-sec .m-quick a,html body #m-notice-sec .m-ref-callout strong,html body #m-notice-sec .m-ref-callout small,html body #m-notice-sec .m-ref-callout .m-ref-go{color:${ql.refTextColor}!important}html body #m-quick-sec .m-quick a svg{stroke:${ql.refTextColor}!important}`);
    const appEl=document.querySelector('#quick-links .app-banner');
    if(appEl){
     appEl.style.display=ql.showApp===false?'none':'';
     if(ql.appBadge)setText(appEl.querySelector('.app-banner-text small'),ql.appBadge);
     if(ql.appTitle)setText(appEl.querySelector('.app-banner-text strong'),ql.appTitle);
     const spans=appEl.querySelectorAll('.app-banner-text > span:not(.app-banner-go)');
     if(ql.appDesc&&spans[0])setText(spans[0],ql.appDesc);
     if(ql.appCta)setLinkTextKeepIcon(appEl.querySelector('.app-banner-go'),ql.appCta,true);
     if(ql.appUrl){try{const u=new URL(ql.appUrl,base);if(['http:','https:'].includes(u.protocol))appEl.href=u.href;}catch(_){}}
    }
    const mApp=document.querySelector('#m-home .m-app');
    if(mApp){
     mApp.style.display=ql.showApp===false?'none':'';
     if(ql.appTitle)setText(mApp.querySelector('.m-app-text strong'),ql.appTitle);
     if(ql.appDesc)setText(mApp.querySelector('.m-app-text small'),ql.appDesc);
     if(ql.appUrl){try{const u=new URL(ql.appUrl,base);if(['http:','https:'].includes(u.protocol))mApp.href=u.href;}catch(_){}}
    }
    const refEl=document.querySelector('#quick-links .quick-banner');
    if(refEl){
     refEl.style.display=ql.showRef===false?'none':'';
     if(ql.refTitle)setText(refEl.querySelector('.quick-text strong'),ql.refTitle);
     if(ql.refDesc)setText(refEl.querySelector('.quick-text small'),ql.refDesc);
     if(ql.refCta)setLinkTextKeepIcon(refEl.querySelector('.quick-go'),ql.refCta,true);
     const subs=refEl.querySelectorAll('.quick-subs .quick-sub');
     if(ql.sub1Text&&subs[0])setLinkTextKeepIcon(subs[0],ql.sub1Text,false);
     if(ql.sub2Text&&subs[1])setLinkTextKeepIcon(subs[1],ql.sub2Text,false);
    }
    const mQuick=document.getElementById('m-quick-sec');
    if(mQuick){mQuick.style.display=ql.showRef===false?'none':'';}
    const mRefCallout=document.querySelector('#m-notice-sec .m-ref-callout');
    if(mRefCallout){
     if(ql.refTitle)setText(mRefCallout.querySelector('.m-ref-left strong'),ql.refTitle);
     if(ql.refDesc)setText(mRefCallout.querySelector('.m-ref-left small'),ql.refDesc);
     if(ql.refCta)setLinkTextKeepIcon(mRefCallout.querySelector('.m-ref-go'),ql.refCta,true);
    }
   }
   for(const [secKey,secSel] of [['events','#events'],['curriculum','#curriculum']]){
    const sc=ms[secKey];if(!sc)continue;
    const secEl=document.querySelector(secSel);
    if(secEl){
     if(sc.eyebrow)setText(secEl.querySelector('.section-eyebrow'),sc.eyebrow);
     if(sc.title)setText(secEl.querySelector('h2'),sc.title);
     if(sc.description)setText(secEl.querySelector('.section-desc'),sc.description);
    }
    if(optColor(sc.bgColor))extraRules.push(`html body ${secSel}{background:${sc.bgColor}!important}`);
    if(optColor(sc.eyebrowColor))extraRules.push(`html body ${secSel} .section-eyebrow{color:${sc.eyebrowColor}!important}`);
    if(optColor(sc.titleColor))extraRules.push(`html body ${secSel} h2{color:${sc.titleColor}!important}`);
    if(optColor(sc.descColor))extraRules.push(`html body ${secSel} .section-desc{color:${sc.descColor}!important}`);
    if(optColor(sc.cardBgColor))extraRules.push(`html body ${secSel} .home-card{background:${sc.cardBgColor}!important}`);
    if(optColor(sc.cardBorderColor))extraRules.push(`html body ${secSel} .home-card{border-color:${sc.cardBorderColor}!important}`);
    if(optColor(sc.cardTitleColor))extraRules.push(`html body ${secSel} .home-card h3,html body ${secSel} .home-card-arrow{color:${sc.cardTitleColor}!important}`);
    if(optColor(sc.cardDescColor))extraRules.push(`html body ${secSel} .home-card p{color:${sc.cardDescColor}!important}`);
    /* 메인 A안(#m-home) 행사·교육 섹션 동기화 */
    const mSecSel=secKey==='events'?'#m-events-sec':'#m-edu-sec';
    const mSecEl=document.querySelector(mSecSel);
    if(mSecEl&&sc.title)setText(mSecEl.querySelector('h2'),sc.title);
    if(mSecEl&&sc.description)setText(mSecEl.querySelector('.m-sec-sub'),sc.description);
    if(optColor(sc.bgColor))extraRules.push(`html body ${mSecSel}{background:${sc.bgColor}!important;padding:16px!important;border-radius:16px!important}`);
    if(optColor(sc.titleColor))extraRules.push(`html body ${mSecSel} h2{color:${sc.titleColor}!important}`);
    if(optColor(sc.descColor))extraRules.push(`html body ${mSecSel} .m-sec-sub{color:${sc.descColor}!important}`);
    if(secKey==='events'){
     if(optColor(sc.cardBgColor))extraRules.push(`html body #m-events .m-ev{background:${sc.cardBgColor}!important}`);
     if(optColor(sc.cardBorderColor))extraRules.push(`html body #m-events .m-ev{border:1px solid ${sc.cardBorderColor}!important}`);
     if(optColor(sc.cardTitleColor))extraRules.push(`html body #m-events .m-ev-body strong{color:${sc.cardTitleColor}!important}`);
     if(optColor(sc.cardDescColor))extraRules.push(`html body #m-events .m-ev-body small{color:${sc.cardDescColor}!important}`);
    }else{
     /* 과목 칩(button[role=tab]) + 교재 미리보기 패널 */
     if(optColor(sc.cardBgColor))extraRules.push(`html body #m-edu button:not(.is-active),html body #m-edu-cards .m-edu-card{background:${sc.cardBgColor}!important}`);
     if(optColor(sc.cardBorderColor))extraRules.push(`html body #m-edu button:not(.is-active),html body #m-edu-cards .m-edu-card,html body #m-edu-preview{border-color:${sc.cardBorderColor}!important}`);
     if(optColor(sc.cardTitleColor))extraRules.push(`html body #m-edu button:not(.is-active),html body #m-edu-cards .m-edu-card-title,html body #m-edu-preview-title{color:${sc.cardTitleColor}!important}`);
     if(optColor(sc.cardDescColor))extraRules.push(`html body #m-edu-preview-desc,html body #m-edu-cards .m-edu-empty{color:${sc.cardDescColor}!important}`);
     if(optColor(sc.chipActiveBg))extraRules.push(`html body #m-edu button.is-active{background:${sc.chipActiveBg}!important;border-color:${sc.chipActiveBg}!important}`);
     if(optColor(sc.chipActiveText))extraRules.push(`html body #m-edu button.is-active{color:${sc.chipActiveText}!important}`);
     if(optColor(sc.previewBgColor))extraRules.push(`html body #m-edu-preview{background:${sc.previewBgColor}!important}`);
     if(optColor(sc.moreBtnBg))extraRules.push(`html body #m-edu-preview .m-edu-btn-primary{background:${sc.moreBtnBg}!important;border-color:${sc.moreBtnBg}!important}`);
    }
   }
   const eduPrevEff=typeof activeVis['edu-preview']==='boolean'?activeVis['edu-preview']:(ms.curriculum?.showPreview!==false);
   publishEduPreviewConfig({...(ms.curriculum||{}),showPreview:eduPrevEff});
   if(ms.notices){
    const no=ms.notices,noEl=document.getElementById('m-notice-sec');
    if(noEl){
     if(no.visible===false)noEl.style.display='none';
     else if(noEl.style.display==='none'&&noEl.querySelector('#m-notices a, #m-notices .m-empty'))noEl.style.display='';
     if(no.title)setText(noEl.querySelector('h2'),no.title);
    }
    if(optColor(no.bgColor))extraRules.push(`html body #m-notice-sec{background:${no.bgColor}!important;padding:16px!important;border-radius:16px!important}`);
    if(optColor(no.titleColor))extraRules.push(`html body #m-notice-sec h2{color:${no.titleColor}!important}`);
    if(optColor(no.cardBgColor))extraRules.push(`html body #m-notices{background:${no.cardBgColor}!important}`);
   }
   if(ms.contact){
    const ct=ms.contact,ctEl=document.querySelector('#contact');
    if(ctEl){
     if(ct.title)setText(ctEl.querySelector('.contact-title'),ct.title);
     if(ct.description)setText(ctEl.querySelector('.contact-desc'),ct.description);
     const links=ctEl.querySelectorAll('.contact-link');
     [[0,ct.phone1Label,ct.phone1],[1,ct.phone2Label,ct.phone2]].forEach(([idx,lbl,ph])=>{
      const a=links[idx];if(!a||(!lbl&&!ph))return;
      const phoneStr=String(ph||(a.querySelector('strong')?.textContent||'')).trim();
      const labelStr=String(lbl||(idx===0?'교재 · 행사 상담 1':'교재 · 행사 상담 2')).trim();
      const metaSm=a.querySelector('.nk-tel-meta small');
      const metaSt=a.querySelector('.nk-tel-meta strong');
      if(metaSm&&metaSt){
       metaSm.textContent=labelStr;
       metaSt.textContent=phoneStr;
      }else{
       const ic=document.createElement('span');ic.className='contact-icon';ic.textContent='📞';
       const st=document.createElement('strong');st.textContent=phoneStr;
       a.replaceChildren(ic,document.createTextNode(labelStr+': '),st);
      }
      if(phoneStr)a.href='tel:'+phoneStr.replace(/[^0-9+-]/g,'');
     });
    }
    if(optColor(ct.bgColor))extraRules.push(`html body #contact.contact-section,html body #contact .nk-contact-card{background:${ct.bgColor}!important}`);
    if(optColor(ct.titleColor))extraRules.push(`html body #contact .contact-title{color:${ct.titleColor}!important}`);
    if(optColor(ct.descColor))extraRules.push(`html body #contact .contact-desc{color:${ct.descColor}!important}`);
    if(optColor(ct.cardBgColor))extraRules.push(`html body #contact .contact-link{background:${ct.cardBgColor}!important}`);
    if(optColor(ct.cardTextColor))extraRules.push(`html body #contact .contact-link,html body #contact .contact-link strong{color:${ct.cardTextColor}!important}`);
   }
  }
  if(isMain){
   extraRules.push(`html body #m-home .m-hero[data-nk-published-hero][data-nk-published-hero][data-nk-published-hero]{padding:0!important}`);
   extraRules.push(`html body #m-home .m-hero h1,html body #m-home .m-hero p{white-space:pre-line!important}`);
   if(settings.heroAlign==='center')extraRules.push(`html body #m-home .m-hero-body,html body #m-home .m-hero-body h1{text-align:center!important;align-items:center!important}`);
   else if(settings.heroAlign==='left')extraRules.push(`html body #m-home .m-hero-body,html body #m-home .m-hero-body h1{text-align:left!important;align-items:flex-start!important}`);
   if(scaleVal!==100)extraRules.push(`html body #m-home .m-hero h1{zoom:${(scaleVal/100).toFixed(2)}}`);
  }
  if(!isMain){
   const sub=doc.inherit?{...(doc.subpage||{}),...(shared.subpage||{})}:{...(shared.subpage||{}),...(doc.subpage||{})};
   if(optColor(sub.bodyBgColor))extraRules.push(`html body.nk-subpage,html body,html body>section:not(#view-hero):not(#page-hero):not(.hero):not(.ai-hero),html body main.board-container{background-color:${sub.bodyBgColor}!important}`);
   if(optColor(sub.cardBgColor))extraRules.push(`html body .card,html body .catalog-card,html body .catalog-controls,html body .board-controls,html body .board-list-surface,html body .proposal-box,html body .nk-proposal-pw-box,html body .nk-lookup-card,html body .nk-receipt-code-card,html body .board-list-head,html body .board-item,html body .reference-help-panel,html body .order-list-box,html body .ai-step,html body .ai-feat{background-color:${sub.cardBgColor}!important}`);
   if(optColor(sub.cardBorderColor))extraRules.push(`html body .card,html body .catalog-card,html body .catalog-controls,html body .board-controls,html body .board-list-surface,html body .catalog-chip:not(.is-active),html body .nk-qty-stepper,html body .proposal-box,html body .nk-proposal-pw-box,html body .nk-lookup-card,html body .nk-lookup-item-chip,html body .nk-lookup-inquiry,html body .board-list-head,html body .board-item,html body .reference-help-panel,html body .order-list-box,html body .form-input,html body .ai-step,html body .ai-feat{border-color:${sub.cardBorderColor}!important}`);
   if(sub.cardRadius!==''&&sub.cardRadius!==undefined&&sub.cardRadius!==null&&Number.isFinite(Number(sub.cardRadius))){
    const rad=num(sub.cardRadius,14,0,36);
    extraRules.push(`html body .card,html body .catalog-card,html body .catalog-controls,html body .board-controls,html body .board-list-surface,html body .proposal-box,html body .nk-proposal-pw-box,html body .nk-lookup-card,html body .reference-help-panel,html body .ai-step,html body .ai-feat{border-radius:${rad}px!important}`);
   }
   if(optColor(sub.headingColor))extraRules.push(`html body .card h3,html body .catalog-card h3,html body .form-section-title,html body .proposal-box #page-title,html body .nk-proposal-tab[aria-selected="true"],html body .nk-lookup-item-cat,html body .nk-lookup-code,html body .board-col-title,html body .board-item-title,html body .ai-step strong,html body .ai-feat strong{color:${sub.headingColor}!important}`);
   if(optColor(sub.textColor))extraRules.push(`html body .card p,html body .catalog-card p,html body .catalog-chip:not(.is-active),html body .form-label,html body .view-content,html body .board-item,html body .ai-step p,html body .ai-feat p{color:${sub.textColor}!important}`);
   if(optColor(sub.accentBgColor))extraRules.push(`html body .btn-action,html body .hashtag-btn.active,html body .hashtag-btn[aria-pressed="true"],html body .catalog-chip.is-active,html body .board-cat-tab.is-active,html body .nk-sticky-summary,html body .nk-file-dl-btn,html body .nk-lookup-actions button.is-primary,html body .ai-btn:not(.ghost){background-color:${sub.accentBgColor}!important;border-color:${sub.accentBgColor}!important}html body .nk-proposal-tab[aria-selected="true"]::after{border-block-end-color:${sub.accentBgColor}!important}`);
   if(optColor(sub.accentTextColor))extraRules.push(`html body .btn-action,html body .hashtag-btn.active,html body .hashtag-btn[aria-pressed="true"],html body .catalog-chip.is-active,html body .board-cat-tab.is-active,html body .nk-file-dl-btn,html body .nk-lookup-actions button.is-primary,html body .ai-btn:not(.ghost){color:${sub.accentTextColor}!important}`);
   const titles=document.querySelectorAll('.form-section-title:not([data-nk-section="lookup"]), .proposal-box #page-title');
   const secTitle1=document.querySelector('[data-nk-section="applicant"]')||titles[0];
   const secTitle2=document.querySelector('[data-nk-section="edu"]')||titles[1];
   const secTitle3=document.querySelector('[data-nk-section="event"]')||titles[2];
   if(sub.section1Title&&secTitle1)setTextKeepSvg(secTitle1,sub.section1Title);
   if(sub.section2Title&&secTitle2)setTextKeepSvg(secTitle2,sub.section2Title);
   if(sub.section3Title&&secTitle3)setTextKeepSvg(secTitle3,sub.section3Title);
   if(sub.submitText){
    const editBanner=document.getElementById('proposal-edit-banner');
    const isProposalEditing=editBanner&&!editBanner.hidden;
    if(!isProposalEditing){
     const sb=document.querySelector('#proposalForm button[type="submit"], #orderForm button[type="submit"], .proposal-box:not(#proposalLookupForm) button[type="submit"], .ai-actions .ai-btn');
     if(sb)setText(sb,sub.submitText);
    }
   }
   if(sub.placeholderText){document.querySelectorAll('.proposal-box textarea.form-input').forEach(inp=>inp.setAttribute('placeholder',sub.placeholderText));}
   if(sub.showHelpPanel!==undefined){const hp=document.getElementById('reference-help-panel');if(hp)hp.hidden=!sub.showHelpPanel;}

   /* 개별 페이지 전용 설정 (doc.pageCustom — 해당 페이지에만 독립 적용) */
   const pc=doc.pageCustom||{};
   const noticeText=String(pc.noticeBanner||'').trim();
   let noticeBox=document.getElementById('nk-page-custom-notice');
   if(noticeText){
    if(!noticeBox){
     noticeBox=document.createElement('div');
     noticeBox.id='nk-page-custom-notice';
     noticeBox.setAttribute('role','note');
     noticeBox.style.cssText='max-width:1080px;margin:18px auto 0;padding:12px 18px;border-radius:12px;border:1px solid #e6dfd3;color:#172451;font-size:.95rem;font-weight:600;line-height:1.55;text-align:center;box-sizing:border-box;';
     h.insertAdjacentElement('afterend',noticeBox);
    }
    noticeBox.style.backgroundColor=optColor(pc.noticeBg)||'#f7f0e4';
    setText(noticeBox,noticeText);
   }else if(noticeBox){noticeBox.remove();}

   if(pc.showHero===false)extraRules.push('html body #view-hero,html body #page-hero,html body .ai-hero{display:none!important}');
   if(pc.showNotice===false&&noticeBox)noticeBox.style.display='none';
   else if(noticeBox&&noticeBox.style.display==='none')noticeBox.style.display='';
   if(pc.catShowControls===false)extraRules.push('html body.catalog-page .catalog-controls{display:none!important}');
   if(pc.catShowChips===false)extraRules.push('html body.catalog-page .catalog-chip-bar{display:none!important}');
   if(['2','3','4'].includes(String(pc.catColsPc||'')))extraRules.push(`@media(min-width:769px){html body.catalog-page :is(#post-list,.main-grid,.gallery-grid){grid-template-columns:repeat(${pc.catColsPc},minmax(0,1fr))!important}}`);
   if(['1','2'].includes(String(pc.catColsMob||'')))extraRules.push(`@media(max-width:768px){html body.catalog-page :is(#post-list,.main-grid,.gallery-grid){grid-template-columns:repeat(${pc.catColsMob},minmax(0,1fr))!important}}`);
   if(['1/1','16/9'].includes(String(pc.catThumbRatio||'')))extraRules.push(`html body.catalog-page :is(.post-thumb,.card-img-wrap){aspect-ratio:${pc.catThumbRatio}!important}`);
   if(pc.catGalleryTitle){const gh=document.getElementById('gallery-heading');if(gh)setText(gh,pc.catGalleryTitle);}
   let catCta=document.getElementById('nk-page-custom-cta');
   const postListEl=document.getElementById('post-list');
   if((pc.catShowCta===true||pcVis.catShowCta===true||mobVis.catShowCta===true)&&postListEl){
    if(!catCta){
     catCta=document.createElement('div');
     catCta.id='nk-page-custom-cta';
     catCta.style.cssText='margin:28px auto 0;padding:22px 20px;border-radius:16px;background:#fbf6ee;border:1px solid #e6dfd3;text-align:center;';
     const a=document.createElement('a');
     a.href='proposal';
     a.className='btn-action';
     a.style.cssText='display:inline-flex;align-items:center;justify-content:center;text-decoration:none;';
     catCta.append(a);
     postListEl.insertAdjacentElement('afterend',catCta);
    }
    const ctaLink=catCta.querySelector('a');
    if(ctaLink)setText(ctaLink,String(pc.catCtaText||'').trim()||'이 프로그램으로 견적 요청하기 →');
   }else if(catCta){catCta.remove();}

   if(pc.brdShowTags===false)extraRules.push('html body #hashtag-area{display:none!important}');
   if(pc.brdShowTools===false)extraRules.push('html body .board-mode-buttons{display:none!important}');
   if(pc.brdShowWrite===false)extraRules.push('html body #btn-user-write{display:none!important}');
   if(pc.brdWriteText){const wb=document.getElementById('btn-user-write');if(wb)setText(wb,pc.brdWriteText);}
   if(pc.brdHelpTitle){const ht=document.querySelector('#reference-help-panel h3, #reference-help-panel strong');if(ht)setText(ht,pc.brdHelpTitle);}

   if(pc.ordShowSummary===false)extraRules.push('html body #nk-order-summary{display:none!important}');
   if(pc.ordSummarySubmit){const os=document.querySelector('#nk-order-summary .nk-summary-submit');if(os)setText(os,pc.ordSummarySubmit);}

   if(pc.prpShowSummary===false)extraRules.push('html body #nk-proposal-summary{display:none!important}');
   const eduSecTitle=document.querySelector('[data-nk-section="edu"]')||document.querySelectorAll('.proposal-box:not(#proposalLookupForm) .form-section-title')[1];
   const evtSecTitle=document.querySelector('[data-nk-section="event"]')||document.querySelectorAll('.proposal-box:not(#proposalLookupForm) .form-section-title')[2];
   if(pc.prpShowEdu===false){extraRules.push('html body #proposal-grid-area{display:none!important}');if(eduSecTitle)eduSecTitle.style.display='none';}
   else if(eduSecTitle&&eduSecTitle.style.display==='none'){eduSecTitle.style.display='';}
   if(pc.prpShowEvent===false){extraRules.push('html body #event-grid-area{display:none!important}');if(evtSecTitle)evtSecTitle.style.display='none';}
   else if(evtSecTitle&&evtSecTitle.style.display==='none'){evtSecTitle.style.display='';}

   if(pc.appShowQr===false)extraRules.push('html body .ai-qr{display:none!important}');
   if(pc.appShowGuide===false)extraRules.push('html body #guide{display:none!important}');
   if(pc.appBtnText){const ab=document.querySelector('.ai-actions .ai-btn:not(.ghost)');if(ab)setText(ab,pc.appBtnText);}

   if(['780','960','1180'].includes(String(pc.pgMaxWidth||'')))extraRules.push(`html body .proposal-box{max-width:${pc.pgMaxWidth}px!important;margin-inline:auto!important}`);
  }

  /* 세분화 블록 스타일 (doc.blockStyles — 메인·서브 공통 정밀 편집) */
  const bs=doc.blockStyles||{};
  const px=(v,min,max)=>v!==''&&v!==undefined&&v!==null&&Number.isFinite(Number(v))?Math.min(max,Math.max(min,Math.round(Number(v)))):null;
  if(isMain){
   /* #m-home 실제 노출 블록 순서 제어 (CSS order만 사용해 PC/모바일 전환·최신 UX와 충돌 방지) */
   const mHome=document.getElementById('m-home');
   const DEF_ORD_PC=['quick','app','hero','cols','edu'];
   const DEF_ORD_MOB=['hero','quick','app','cols','edu'];
   const normOrd=(raw,fallback)=>{const out=[];[...(Array.isArray(raw)?raw:[]),...fallback].forEach(id=>{if(fallback.includes(id)&&!out.includes(id))out.push(id);});return out;};
   const hasOrd=(Array.isArray(bs.blockOrder)&&bs.blockOrder.length)||(Array.isArray(pcOv.blockOrder)&&pcOv.blockOrder.length)||(Array.isArray(mobOv.blockOrder)&&mobOv.blockOrder.length);
   if(mHome&&hasOrd){
    const basePcOrd=normOrd(bs.blockOrder,DEF_ORD_PC);
    const baseMobOrd=Array.isArray(bs.blockOrder)&&bs.blockOrder.length?normOrd(bs.blockOrder,DEF_ORD_MOB):DEF_ORD_MOB;
    const pcOrd=Array.isArray(pcOv.blockOrder)&&pcOv.blockOrder.length?normOrd(pcOv.blockOrder,DEF_ORD_PC):basePcOrd;
    const mobOrd=Array.isArray(mobOv.blockOrder)&&mobOv.blockOrder.length?normOrd(mobOv.blockOrder,DEF_ORD_MOB):baseMobOrd;
    const ordSel={quick:'html body #m-home > #m-quick-sec',app:'html body #m-home > .m-app',hero:'html body #m-home > .m-hero',cols:'html body #m-home > .m-cols',edu:'html body #m-home > #m-edu-sec'};
    extraRules.push('html body #m-home{display:flex!important;flex-direction:column!important}');
    pushDevRule('pc',pcOrd.map((id,i)=>`${ordSel[id]}{order:${i+1}!important}`).join(''));
    pushDevRule('mobile',mobOrd.map((id,i)=>`${ordSel[id]}{order:${i+1}!important}`).join(''));
   }
   const pcSwap=typeof pcVis.colsSwap==='boolean'?pcVis.colsSwap:bs.colsSwap===true;
   const mobSwap=typeof mobVis.colsSwap==='boolean'?mobVis.colsSwap:bs.colsSwap===true;
   if(pcSwap)pushDevRule('pc','html body #m-home .m-cols #m-events-sec{order:1!important}html body #m-home .m-cols #m-notice-sec{order:2!important}');
   if(mobSwap)pushDevRule('mobile','html body #m-home .m-cols{display:flex!important;flex-direction:column!important}html body #m-home .m-cols #m-events-sec{order:1!important}html body #m-home .m-cols #m-notice-sec{order:2!important}');
   /* 바로가기 (모바일) 세분화 */
   const qh=document.querySelector('#m-quick-sec > h2');
   if(qh){if(!qh.dataset.origText)qh.dataset.origText=qh.textContent;setText(qh,bs.quickTitle||qh.dataset.origText);}
   if(['2','3','4'].includes(String(bs.quickCols||'')))extraRules.push(`html body #m-quick-sec .m-quick{grid-template-columns:repeat(${bs.quickCols},minmax(0,1fr))!important}`);
   if(bs.quickShowIcon===false)extraRules.push('html body #m-quick-sec .m-quick a :is(svg,img){display:none!important}');
   const qRad=px(bs.quickRadius,0,28);if(qRad!==null)extraRules.push(`html body #m-quick-sec .m-quick a{border-radius:${qRad}px!important}`);
   const qFs=px(bs.quickFontSize,11,18);if(qFs!==null)extraRules.push(`html body #m-quick-sec .m-quick a{font-size:${qFs}px!important}`);
   /* 주문 앱 배너 세분화 */
   if(bs.appShowQr===false)extraRules.push('html body #m-home .m-app .m-app-qr{display:none!important}');
   const appRad=px(bs.appRadius,0,32);if(appRad!==null)extraRules.push(`html body #m-home .m-app{border-radius:${appRad}px!important}`);
   const appPad=px(bs.appPadY,8,36);if(appPad!==null)extraRules.push(`html body #m-home .m-app{padding-top:${appPad}px!important;padding-bottom:${appPad}px!important}`);
   const appTs=px(bs.appTitleSize,13,24);if(appTs!==null)extraRules.push(`html body #m-home .m-app strong{font-size:${appTs}px!important}`);
   /* 메인 히어로 카드 세분화 */
   if(bs.heroVisible===false)extraRules.push('html body #m-home .m-hero{display:none!important}');
   const hRad=px(bs.heroRadius,0,36);if(hRad!==null)extraRules.push(`html body #m-home .m-hero{border-radius:${hRad}px!important}`);
   const hTs=px(bs.heroTitleSize,20,46);if(hTs!==null)extraRules.push(`html body #m-home .m-hero h1{font-size:${hTs}px!important}`);
   const hDs=px(bs.heroDescSize,12,22);if(hDs!==null)extraRules.push(`html body #m-home .m-hero p{font-size:${hDs}px!important}`);
   if(bs.heroImgPos==='right')extraRules.push('@media(min-width:769px){html body #m-home .m-hero img{order:2}html body #m-home .m-hero .m-hero-body{order:1}}');
   else if(bs.heroImgPos==='top')extraRules.push('html body #m-home .m-hero{grid-template-columns:1fr!important;display:flex!important;flex-direction:column!important}html body #m-home .m-hero img{width:100%!important;height:auto!important}@media(min-width:769px){html body #m-home .m-hero img{max-height:280px!important}}');
   /* 공지사항 세분화 */
   if(bs.noShowMore===false)extraRules.push('html body #m-notice-sec .m-head a{display:none!important}');
   if(bs.noMoreText){const a=document.querySelector('#m-notice-sec .m-head a');if(a)setText(a,bs.noMoreText);}
   if(bs.noShowDate===false)extraRules.push('html body #m-notices small,html body #m-notices time{display:none!important}');
   const noTs=px(bs.noTitleSize,15,28);if(noTs!==null)extraRules.push(`html body #m-notice-sec h2{font-size:${noTs}px!important}`);
   const noIs=px(bs.noItemSize,12,18);if(noIs!==null)extraRules.push(`html body #m-notices a,html body #m-notices a strong{font-size:${noIs}px!important}`);
   const noRad=px(bs.noCardRadius,0,28);if(noRad!==null)extraRules.push(`html body #m-notices{border-radius:${noRad}px!important}`);
   /* 행사 프로그램 세분화 */
   if(bs.evShowDesc===false)extraRules.push('html body #m-events .m-ev-body small{display:none!important}');
   const evTs=px(bs.evTitleSize,15,28);if(evTs!==null)extraRules.push(`html body #m-events-sec h2{font-size:${evTs}px!important}`);
   const evRad=px(bs.evCardRadius,0,28);if(evRad!==null)extraRules.push(`html body #m-events .m-ev{border-radius:${evRad}px!important}`);
   const evTw=px(bs.evThumbW,80,180);if(evTw!==null)extraRules.push(`html body #m-events .m-ev img{width:${evTw}px!important}`);
   /* 교육·과목 칩 세분화 */
   if(bs.cuShowMore===false)extraRules.push('html body #m-edu-sec .m-head a{display:none!important}');
   if(bs.cuMoreLinkText){const a=document.querySelector('#m-edu-sec .m-head a');if(a)setText(a,bs.cuMoreLinkText);}
   const cuTs=px(bs.cuTitleSize,15,28);if(cuTs!==null)extraRules.push(`html body #m-edu-sec h2{font-size:${cuTs}px!important}`);
   if(bs.cuChipSize==='sm')extraRules.push('html body #m-edu button{min-height:34px!important;padding:0 13px!important;font-size:13px!important}');
   else if(bs.cuChipSize==='lg')extraRules.push('html body #m-edu button{min-height:48px!important;padding:0 22px!important;font-size:16px!important}');
   if(bs.cuChipShape==='rounded')extraRules.push('html body #m-edu button{border-radius:12px!important}');
   else if(bs.cuChipShape==='square')extraRules.push('html body #m-edu button{border-radius:6px!important}');
   /* 교재 미리보기 패널 세분화 */
   if(bs.cuShowIcon===false)extraRules.push('html body #m-edu-preview-icon{display:none!important}');
   const cuPR=px(bs.cuPanelRadius,0,32);if(cuPR!==null)extraRules.push(`html body #m-edu-preview{border-radius:${cuPR}px!important}`);
   const cuCR=px(bs.cuCardRadius,0,24);if(cuCR!==null)extraRules.push(`html body #m-edu-cards .m-edu-card{border-radius:${cuCR}px!important}`);
   const cuCF=px(bs.cuCardFontSize,11,18);if(cuCF!==null)extraRules.push(`html body #m-edu-cards .m-edu-card-title{font-size:${cuCF}px!important}`);
   if(['2','3','4'].includes(String(bs.cuColsPc||'')))extraRules.push(`@media(min-width:769px){html body #m-edu-cards{grid-template-columns:repeat(${bs.cuColsPc},minmax(0,1fr))!important}}`);
   if(['1','2'].includes(String(bs.cuColsMob||'')))extraRules.push(`@media(max-width:768px){html body #m-edu-cards{grid-template-columns:repeat(${bs.cuColsMob},minmax(0,1fr))!important}}`);
  }else{
   /* 서브 페이지 세분화 타이포·여백·버튼 스타일 */
   const sTs=px(bs.subTitleSize,14,26);if(sTs!==null)extraRules.push(`html body :is(.catalog-card-title,.card h3,.form-section-title,.board-post-link,.board-list-row > div:nth-child(3) > span:last-child){font-size:${sTs}px!important}`);
   const sBs=px(bs.subBodySize,12,20);if(sBs!==null)extraRules.push(`html body :is(.card p,.view-content,.form-label,.ai-step p){font-size:${sBs}px!important}`);
   const sPad=px(bs.subCardPad,6,32);if(sPad!==null)extraRules.push(`html body :is(.catalog-card-body,.card-body,.proposal-box,.intro-box){padding:${sPad}px!important}`);
   const sBR=px(bs.subBtnRadius,4,99);if(sBR!==null)extraRules.push(`html body :is(.btn,.btn-action,.btn-submit,.btn-list,.ai-btn,.nk-summary-submit){border-radius:${sBR}px!important}`);
   if(bs.subBtnStyle==='flat')extraRules.push('html body :is(.btn,.btn-action,.btn-submit,.btn-list,.ai-btn,.nk-summary-submit,.catalog-chip){background-image:none!important;box-shadow:none!important;transform:none!important}');
   else if(bs.subBtnStyle==='pill')extraRules.push('html body :is(.btn,.btn-action,.btn-submit,.btn-list,.ai-btn,.nk-summary-submit){border-radius:999px!important}');
  }
  if(bs.btnStyle==='flat')extraRules.push('html body :is(.btn,.btn-action,.btn-submit,.m-edu-btn,.m-chips button){background-image:none!important;box-shadow:none!important}');
  else if(bs.btnStyle==='pill')extraRules.push('html body :is(.btn,.btn-action,.btn-submit,.m-edu-btn){border-radius:999px!important}');

  /* PC/모바일 개별 숨김·활성 규칙 (비율·치수는 유지, 표시·활성만 기기별 독립 제어) */
  const devVisRules=isMain?{
   quick:['html body #m-quick-sec','block','block'],
   app:['html body #m-home .m-app','flex','flex'],
   hero:['html body #m-home .m-hero','flex','block'],
   notice:['html body #m-notice-sec','block','block'],
   events:['html body #m-events-sec','block','block'],
   edu:['html body #m-edu-sec','block','block'],
   'edu-preview':['html body #m-edu-preview',null,null],
   quickShowIcon:['html body #m-quick-sec .m-quick a svg','block','block'],
   appShowQr:['html body #m-home .m-app .m-app-qr','flex','flex'],
   heroShowEyebrow:['html body #m-home .m-hero .m-hero-body > span,html body .hero .hero-eyebrow','inline-block','inline-block'],
   heroShowArt:['html body #m-home .m-hero img,html body .hero .hero-v2-art','block','block'],
   noShowMore:['html body #m-notice-sec .m-head a','inline','inline'],
   noShowDate:['html body #m-notices small,html body #m-notices time','inline','inline'],
   evShowDesc:['html body #m-events .m-ev-body small','-webkit-box','-webkit-box'],
   cuShowMore:['html body #m-edu-sec .m-head a','inline','inline'],
   cuShowIcon:['html body #m-edu-preview-icon','flex','flex'],
   cuQuoteVisible:['html body #m-edu-quote-link','inline-flex','inline-flex']
  }:{
   'sub-hero':['html body #view-hero,html body #page-hero,html body .ai-hero','flex','flex'],
   pgShowHero:['html body #view-hero,html body #page-hero,html body .ai-hero','flex','flex'],
   'sub-notice':['html body #nk-page-custom-notice','block','block'],
   'sub-controls':['html body.catalog-page .catalog-controls:not([hidden]),html body #nk-order-summary:not([hidden]),html body #nk-proposal-summary:not([hidden])','block','block'],
   catShowControls:['html body.catalog-page .catalog-controls:not([hidden])','block','block'],
   catShowChips:['html body.catalog-page .catalog-chip-bar:not([hidden])','flex','flex'],
   catShowCta:['html body #nk-page-custom-cta:not([hidden])','block','block'],
   brdShowTags:['html body #hashtag-area:not([hidden])','flex','flex'],
   brdShowTools:['html body .board-mode-buttons:not([hidden])','flex','flex'],
   brdShowWrite:['html body #btn-user-write:not([hidden])','inline-flex','inline-flex'],
   subShowHelpPanel:['html body #reference-help-panel:not([hidden])','flex','flex'],
   ordShowSummary:['html body #nk-order-summary:not([hidden])','flex','flex'],
   prpShowSummary:['html body #nk-proposal-summary:not([hidden])','flex','flex'],
   prpShowEdu:['html body #proposal-grid-area','grid','grid'],
   prpShowEvent:['html body #event-grid-area','grid','grid'],
   appShowQr:['html body .ai-qr','flex','flex'],
   appShowGuide:['html body #guide','block','block']
  };
  for(const [dev,visMap] of [['pc',pcVis],['mobile',mobVis]]){
   Object.entries(visMap).forEach(([vk,val])=>{
    if(typeof val!=='boolean'||!devVisRules[vk])return;
    const [sel,dispPc,dispMob]=devVisRules[vk];
    if(val===false)pushDevRule(dev,`${sel}{display:none!important}`);
    else{const disp=dev==='pc'?dispPc:dispMob;if(disp)pushDevRule(dev,`${sel}{display:${disp}!important}`);}
   });
  }
  if(!isMain&&doc.pageCustom?.catShowCta!==true){
   if(pcVis.catShowCta!==true)pushDevRule('pc','html body #nk-page-custom-cta{display:none!important}');
   if(mobVis.catShowCta!==true)pushDevRule('mobile','html body #nk-page-custom-cta{display:none!important}');
  }
  const css=`${root}{height:auto!important;min-height:${dh}px!important;padding:${dp}px 24px!important;background:${bgCss}!important;flex-shrink:0}${root} h1{color:${tc}!important;white-space:pre-line!important}${root} p{color:${dc}!important;white-space:pre-line!important}${settings.decoration===false?root+'::before,'+root+'::after{display:none!important}':''}${alignCss}${scaleCss}@media(max-width:768px){${root}{min-height:${mh}px!important;padding:${mp}px 20px!important}}${extraRules.join('')}`;
  if(style.textContent!==css)style.textContent=css;
  /* Inline important values also outrank legacy ID-based important declarations. */
  const put=(el,key,value)=>{if(el && (el.style.getPropertyValue(key)!==value||el.style.getPropertyPriority(key)!=='important'))el.style.setProperty(key,value,'important');};
   if(!isMain){
    const subHeroBase=h.id==='page-hero'?doc.pageCustom?.pgShowHero!==false:doc.pageCustom?.showHero!==false;
    const subHeroVis=typeof activeVis['sub-hero']==='boolean'?activeVis['sub-hero']:(h.id==='page-hero'&&typeof activeVis.pgShowHero==='boolean'?activeVis.pgShowHero:subHeroBase);
    if(!subHeroVis)put(h,'display','none');
    else if(h.id==='page-hero')put(h,'display','flex');
    else if(h.style.getPropertyValue('display')==='none')h.style.removeProperty('display');
   }
  put(h,'min-height',(mobile?mh:dh)+'px');put(h,'padding',(mobile?mp:dp)+'px '+(mobile?20:24)+'px');put(h,'height','auto');put(h,'background',bgCss);put(h1,'color',tc);put(p,'color',dc);
  if(isMain){
   const eyebrowEl=h.querySelector('.hero-eyebrow');
   if(eyebrowEl){
    eyebrowEl.style.display=settings.showEyebrow===false?'none':'';
    if(settings.eyebrowText)setText(eyebrowEl,settings.eyebrowText);
    if(optColor(settings.badgeBgColor))put(eyebrowEl,'background',settings.badgeBgColor);
    if(optColor(settings.badgeTextColor)){put(eyebrowEl,'color',settings.badgeTextColor);put(eyebrowEl,'border-color',toRgba(settings.badgeTextColor,0.28));}
   }
   const artEl=h.querySelector('.hero-v2-art');
   if(artEl)artEl.style.display=settings.showArt===false?'none':'';
   const circleEl=h.querySelector('.hero-v2-art svg circle');
   if(circleEl){
    const cFill=color(settings.circleColor,typeof window.deriveNkHeroCircleColor==='function'?window.deriveNkHeroCircleColor(bg):'#f3eadb');
    circleEl.setAttribute('fill',cFill);put(circleEl,'fill',cFill);
   }
   const button=h.querySelector('.hero-v2-actions .btn');
   if(button&&doc.button){
    setText(button,doc.button.text);
    try{const url=new URL(doc.button.url,base);if(['http:','https:','tel:','mailto:'].includes(url.protocol)){if(url.origin===base.origin&&url.pathname.startsWith(base.pathname)){const rel=url.pathname.slice(base.pathname.length);if(!rel.includes('/'))url.pathname=/^index\.html$/i.test(rel)?base.pathname:base.pathname+rel.replace(/\.html$/i,'');}button.href=url.href;}}catch(_){}
    if(optColor(settings.btnBgColor)){put(button,'background',settings.btnBgColor);put(button,'border-color',settings.btnBgColor);}
    if(optColor(settings.btnTextColor))put(button,'color',settings.btnTextColor);
   }
   const ghostBtn=h.querySelector('.hero-v2-actions .btn-ghost');
   if(ghostBtn){
    const gb=doc.ghostButton||{};
    ghostBtn.style.display=gb.visible===false?'none':'';
    if(gb.text)setText(ghostBtn,gb.text);
    if(gb.url){
     if(String(gb.url).startsWith('#'))ghostBtn.setAttribute('href',gb.url);
     else{try{const u=new URL(gb.url,base);if(['http:','https:','tel:','mailto:'].includes(u.protocol))ghostBtn.href=u.href;}catch(_){}}
    }
    const gCol=optColor(settings.ghostBtnColor)||optColor(settings.btnBgColor);
    if(gCol){put(ghostBtn,'color',gCol);put(ghostBtn,'border-color',gCol);}
   }
   const tagsEl=h.querySelector('.hero-v2-tags');
   if(tagsEl){
    tagsEl.style.display=settings.showTags===false?'none':'';
    if(typeof settings.tagsText==='string'&&settings.tagsText.trim()){
     const items=settings.tagsText.split(',').map(s=>s.trim()).filter(Boolean);
     const cur=[...tagsEl.querySelectorAll('li')].map(li=>li.textContent);
     if(JSON.stringify(items)!==JSON.stringify(cur)){
      tagsEl.replaceChildren(...items.map(t=>{const li=document.createElement('li');li.textContent=t;return li;}));
     }
    }
    if(optColor(settings.tagColor)){put(tagsEl,'color',settings.tagColor);tagsEl.querySelectorAll('li').forEach(li=>put(li,'color',settings.tagColor));}
   }
   if(cfg&&typeof window.applyNkHeroVisuals==='function')window.applyNkHeroVisuals(h,cfg);
   /* 메인 A안(#m-home .m-hero) 히어로 카드 동기화 (구버전 기본 문구는 새 기본 카피 유지) */
   const isLegTitle=v=>/^우리 원에 필요한 모든 즐거움\s*(?:<br\s*\/?>|\r?\n)\s*뉴키즈\s*\(New Kids\)\s*$/i.test(String(v||'').trim());
   const isLegDesc=v=>/^검증된 영유아 교재부터 특별한 원어민 행사까지,\s*(?:<br\s*\/?>|\r?\n)?\s*선생님과 아이들이 모두 행복한 교육 파트너\s*$/i.test(String(v||'').trim());
   const mHero=document.querySelector('#m-home .m-hero');
   if(mHero){
    mHero.setAttribute('data-nk-published-hero','');
    const mh1=mHero.querySelector('.m-hero-body h1');
    const mpEl=mHero.querySelector('.m-hero-body p');
    const mEyebrow=mHero.querySelector('.m-hero-body > span');
    const mBody=mHero.querySelector('.m-hero-body');
    const mImg=mHero.querySelector('img');
    const nextTitle=doc.title||(cfg&&cfg.main_hero_title)||'';
    const nextDesc=doc.description||(cfg&&cfg.main_hero_desc)||'';
    if(nextTitle&&!isLegTitle(nextTitle))setText(mh1,nextTitle);
    if(nextDesc&&!isLegDesc(nextDesc))setText(mpEl,nextDesc);
    put(mHero,'background',bg);
    put(mHero,'padding','0');
    put(mHero,'min-height',(mobile?mh:dh)+'px');
    put(mh1,'color',tc);
    put(mpEl,'color',dc);
    if(mBody)put(mBody,'padding',(mobile?mp:dp)+'px '+(mobile?18:40)+'px');
    if(mEyebrow){
     mEyebrow.style.display=settings.showEyebrow===false?'none':'';
     if(settings.eyebrowText)setTextKeepSvg(mEyebrow,settings.eyebrowText);
     if(optColor(settings.badgeTextColor))put(mEyebrow,'color',settings.badgeTextColor);
     if(optColor(settings.badgeBgColor)){put(mEyebrow,'background',settings.badgeBgColor);}
    }
    if(mImg){
     mImg.style.display=settings.showArt===false?'none':'';
     if(!mImg.dataset.origSrc)mImg.dataset.origSrc=mImg.getAttribute('src')||'m-hero.jpg';
     if(mImg.dataset.origAlt===undefined)mImg.dataset.origAlt=mImg.getAttribute('alt')||'';
     if(mImg.dataset.origObjPos===undefined)mImg.dataset.origObjPos=mImg.style.objectPosition||'';
     const cfgImg=cfg&&typeof window.isValidHeroImageUrl==='function'&&window.isValidHeroImageUrl(cfg.main_hero_image)?cfg.main_hero_image:'';
     const nextSrc=heroImg||cfgImg||mImg.dataset.origSrc;
     if(nextSrc&&mImg.getAttribute('src')!==nextSrc)mImg.setAttribute('src',nextSrc);
     const nextAlt=typeof settings.imageAlt==='string'&&settings.imageAlt.trim()?settings.imageAlt.trim():mImg.dataset.origAlt;
     if(mImg.getAttribute('alt')!==nextAlt)mImg.setAttribute('alt',nextAlt);
     if(safeObjPos)put(mImg,'object-position',safeObjPos);
     else if(mImg.dataset.origObjPos)mImg.style.objectPosition=mImg.dataset.origObjPos;
     else mImg.style.removeProperty('object-position');
    }
    const mPoints=mHero.querySelector('.m-hero-points');
    if(mPoints){
     mPoints.style.display=settings.showPoints===false?'none':'';
     if(typeof settings.pointsText==='string'&&settings.pointsText.trim()){
      const items=settings.pointsText.split(',').map(s=>s.trim()).filter(Boolean).slice(0,6);
      const cur=[...mPoints.querySelectorAll('li')].map(li=>String(li.textContent||'').trim());
      if(items.length&&JSON.stringify(items)!==JSON.stringify(cur)){
       const checkSvgTpl=mPoints.querySelector('li svg');
       mPoints.replaceChildren(...items.map(t=>{
        const li=document.createElement('li');
        if(checkSvgTpl)li.appendChild(checkSvgTpl.cloneNode(true));
        li.appendChild(document.createTextNode(' '+t));
        return li;
       }));
      }
     }
    }
   }
   const sections=Array.isArray(doc.sections)?doc.sections:[];
   const unique=[...new Set(sections.map(s=>s.id).filter(id=>selectors[id]))];
   const elements=unique.map(id=>document.querySelector(selectors[id])).filter(Boolean);
   if(elements.length && elements.every(el=>el.parentNode===document.body)){const footer=document.querySelector('footer');const ordered=[...document.body.children].filter(el=>elements.includes(el));if(ordered.some((el,i)=>el!==elements[i]))elements.forEach(el=>document.body.insertBefore(el,footer));}
   sections.forEach(s=>{const el=selectors[s.id]&&document.querySelector(selectors[s.id]);if(el){const display=s.visible===false?'none':'';if(el.style.display!==display)el.style.display=display;}});
   const mSectionVis={events:'#m-events-sec',curriculum:'#m-edu-sec'};
   sections.forEach(s=>{
    if(s.id==='quick-links'){
     const qlHide=s.visible===false;
     const mApp=document.querySelector('#m-home .m-app');
     if(mApp){const effApp=typeof activeVis.app==='boolean'?activeVis.app:(!qlHide&&doc.mainSections?.quickLinks?.showApp!==false);const d=effApp?'':'none';if(mApp.style.display!==d)mApp.style.display=d;}
     const mQuick=document.getElementById('m-quick-sec');
     if(mQuick){const effQ=typeof activeVis.quick==='boolean'?activeVis.quick:(!mobile?false:(!qlHide&&doc.mainSections?.quickLinks?.showRef!==false));const d=(typeof pcVis.quick==='boolean'||typeof mobVis.quick==='boolean')?'':(effQ?'':'none');if(mQuick.style.display!==d)mQuick.style.display=d;}
    }else if(mSectionVis[s.id]){
     const vKey=s.id==='events'?'events':'edu';
     const mEl=document.querySelector(mSectionVis[s.id]);
     if(mEl){const effS=typeof activeVis[vKey]==='boolean'?activeVis[vKey]:(s.visible!==false);const d=(typeof pcVis[vKey]==='boolean'||typeof mobVis[vKey]==='boolean')?'':(effS?'':'none');if(mEl.style.display!==d)mEl.style.display=d;}
    }
   });
  }
  if(!observer){
   const options={childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['style']};
   observer=new MutationObserver(()=>{
    observer.disconnect();
    try{if(current)apply(current,shared);}finally{if(observer)observer.observe(h,options);}
   });
   observer.observe(h,options);
  }
 }
 function refreshFromSiteConfig(){
  if(!isMain||preview||new URLSearchParams(location.search).has('nk_verify'))return;
  const h=hero();if(!h)return;
  const options={childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['style']};
  if(observer)observer.disconnect();
  try{
   if(current)apply(current,shared);
   else if(window.__nkSiteConfig&&typeof window.applyNkHeroVisuals==='function')window.applyNkHeroVisuals(h,window.__nkSiteConfig);
  }finally{if(observer&&current)observer.observe(h,options);}
 }
 function key(){
  if(isMain)return 'main';
  const hash=location.hash.slice(1);let code=hash;
  if(slug==='child')code=hash||'korean';
  else if(slug==='notice')code=hash||(window.GLOBAL_CATEGORIES||[]).find(c=>c.type==='BOARD')?.code||'notice';
  else if(slug==='program')code=hash||(window.GLOBAL_CATEGORIES||[]).find(c=>c.type==='EVENT')?.code||'season';
  else if(slug==='page'){const params=new URLSearchParams(location.search);code=params.get('id')||params.get('c')||'';}
  else code=slug;
  return /^[a-z0-9_-]+$/i.test(code)?'page:'+code:null;
 }
 async function refresh(){
  if(preview)return;const request=++ticket;
  const k=key();if(!k||!client)return;
  try{const {data,error}=await client.from('page_editor_publications').select('page_key,document').in('page_key',[k,'page:defaults']);if(error||request!==ticket)return;const doc=(data||[]).find(x=>x.page_key===k)?.document;if(doc)apply(doc,(data||[]).find(x=>x.page_key==='page:defaults')?.document||{});}catch(error){console.warn('페이지 디자인 조회 실패',error);}
 }
 function refreshChrome(){
  if(!current)return;
  const layout={...(shared?.layout||{}),...(current?.layout||{})};
  if(layout.logoTitle){const el=document.querySelector('header .logo-text strong');if(el)setText(el,layout.logoTitle);}
  if(layout.logoSub){const el=document.querySelector('header .logo-text small');if(el)setText(el,layout.logoSub);}
  if(layout.footerCopy){const el=document.querySelector('footer a[href*="admin"]');if(el)setText(el,layout.footerCopy);}
 }
 window.NKPageDesign={apply,refreshFromSiteConfig,refreshChrome};
 /* 편집기 미리보기(?nkpreview=1) 전용 블록 호버·선택 하이라이트 오버레이 */
 let activeSel='',activeLbl='';
 function ensureOverlay(id,borderCss,bgCss){
  let box=document.getElementById(id);
  if(!box){
   box=document.createElement('div');box.id=id;
   box.style.cssText=`position:fixed;z-index:99990;pointer-events:none;border:${borderCss};background:${bgCss};border-radius:10px;transition:top .12s,left .12s,width .12s,height .12s,opacity .15s;opacity:0;box-sizing:border-box;`;
   const tag=document.createElement('span');
   tag.style.cssText='position:absolute;top:-22px;left:0;background:#172451;color:#fff;font-size:11px;font-weight:700;padding:2px 8px;border-radius:6px 6px 6px 0;white-space:nowrap;box-shadow:0 2px 6px rgba(0,0,0,.2);font-family:Pretendard,sans-serif;';
   box.append(tag);document.body.append(box);
  }
  return box;
 }
 function placeOverlay(box,el,label){
  if(!el){box.style.opacity='0';return;}
  const r=el.getBoundingClientRect();
  if(r.width<4||r.height<4){box.style.opacity='0';return;}
  box.style.top=Math.max(2,r.top-3)+'px';box.style.left=Math.max(2,r.left-3)+'px';
  box.style.width=(r.width+6)+'px';box.style.height=(r.height+6)+'px';
  box.style.opacity='1';
  const tag=box.firstElementChild;
  if(tag){tag.textContent=label;tag.style.top=r.top<28?'4px':'-22px';tag.style.left=r.top<28?'4px':'0';}
 }
 function syncActiveOverlay(){
  if(!preview||!activeSel)return;
  const el=document.querySelector(activeSel);
  const box=ensureOverlay('nk-preview-active-box','2.5px solid #2563eb','rgba(37,99,235,0.06)');
  placeOverlay(box,el,'📍 편집 중: '+activeLbl);
 }
 if(preview){
  const hoverMap=[
   ['#m-edu-preview','교재 미리보기 패널'],
   ['#m-edu-sec, #m-edu','교육 프로그램 · 과목 칩'],
   ['#m-events-sec','행사 프로그램 섹션'],
   ['#m-notice-sec','공지사항 섹션'],
   ['#m-quick-sec','바로가기 (모바일)'],
   ['#m-home .m-app','주문 앱 설치 배너'],
   ['#m-home .m-hero','메인 히어로 카드'],
   ['#nk-page-custom-notice','상단 개별 안내 배너'],
   ['#nk-page-custom-cta','하단 견적 유도 배너'],
   ['.catalog-controls','카테고리 필터 · 찜 영역'],
   ['#post-list','본문 카드 목록'],
   ['#board-list-wrapper','게시판 목록'],
   ['#nk-order-summary, #nk-proposal-summary','실시간 요약 바'],
   ['#view-hero, #page-hero, .ai-hero','상단 배너 (히어로)'],
   ['header','상단 헤더 · 메뉴'],
   ['footer','하단 푸터']
  ];
  let hoverRaf=0,lastMouseEvent=null;
  document.addEventListener('mousemove',e=>{
   lastMouseEvent=e;
   if(hoverRaf)return;
   hoverRaf=requestAnimationFrame(()=>{
    hoverRaf=0;
    const ev=lastMouseEvent;if(!ev)return;
    const box=ensureOverlay('nk-preview-hover-box','2px dashed #3b82f6','rgba(59,130,246,0.04)');
    const hit=hoverMap.find(([sel])=>ev.target&&typeof ev.target.closest==='function'&&ev.target.closest(sel));
    if(!hit){box.style.opacity='0';return;}
    const el=ev.target.closest(hit[0]);
    placeOverlay(box,el,'✏️ 클릭해서 편집: '+hit[1]);
   });
  },{passive:true});
  document.addEventListener('mouseleave',()=>{const b=document.getElementById('nk-preview-hover-box');if(b)b.style.opacity='0';});
  window.addEventListener('scroll',syncActiveOverlay,{passive:true});
 }
 window.addEventListener('message',event=>{
  if(!preview||event.source!==window.parent||event.origin!==location.origin)return;
  if(event.data?.type==='nk-page-editor-preview'){apply(event.data.document,event.data.common);setTimeout(syncActiveOverlay,60);window.parent.postMessage({type:'nk-page-editor-preview-applied'},location.origin);}
  if(event.data?.type==='nk-page-editor-highlight'){
   activeSel=String(event.data.selector||'');activeLbl=String(event.data.label||'');
   const el=activeSel?document.querySelector(activeSel):null;
   if(el){try{el.scrollIntoView({behavior:'smooth',block:'center'});}catch(_){}}
   setTimeout(syncActiveOverlay,120);
  }
 });
 let resizeTimer=0;
 window.addEventListener('resize',()=>{clearTimeout(resizeTimer);resizeTimer=setTimeout(()=>{if(current)apply(current,shared);syncActiveOverlay();},120);});
 window.addEventListener('hashchange',()=>{ticket++;current=null;if(observer){observer.disconnect();observer=null;}const h=hero();if(h){['min-height','padding','height','background','display'].forEach(k=>h.style.removeProperty(k));h.querySelector('h1, .hero-legacy-title')?.style.removeProperty('color');h.querySelector('p')?.style.removeProperty('color');h.removeAttribute('data-nk-published-hero');}document.getElementById('nk-published-design')?.remove();document.getElementById('nk-page-custom-notice')?.remove();document.getElementById('nk-page-custom-cta')?.remove();if(preview){setTimeout(()=>window.parent.postMessage({type:'nk-page-editor-preview-ready'},location.origin),50);return;}setTimeout(refresh,100);});
 function start(){if(preview){window.parent.postMessage({type:'nk-page-editor-preview-ready'},location.origin);return;}let tries=0;const timer=setInterval(()=>{if(window.sb){client=window.sb;clearInterval(timer);setTimeout(refresh,300);}else if(++tries>=100)clearInterval(timer);},100);}
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start();
})();
