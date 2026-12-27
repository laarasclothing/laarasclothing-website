/* Shared app-style pieces for the public pages (Dec 2026 revamp):
   - "Customer login" button in the header (→ /book/#/account, the same sign-in as the app)
   - on phones, an app-like bottom bar: Start your order + WhatsApp, and Home · Styles · Studio · Login. */
(function(){
  var B=document.body,head=document.querySelector('header.top .wrap');
  var sp=function(en,hi){return '<span data-l="en">'+en+'</span><span data-l="hi">'+hi+'</span>'};
  if(head&&!head.querySelector('.login-btn')){
    var a=document.createElement('a');a.className='login-btn';a.href='/book/#/account';
    a.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/></svg>'+sp('Customer login','ग्राहक लॉगिन');
    var wa=head.querySelector('.btn-wa');if(wa)wa.remove();
    head.appendChild(a);
  }
  var p=location.pathname.replace(/index\.html$/,'');
  var on=p==='/'?'home':/shop/.test(p)?'styles':/contact/.test(p)?'studio':'';
  var ic={home:'<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
    styles:'<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
    studio:'<path d="M4 20V8l8-5 8 5v12"/><path d="M9 20v-6h6v6"/>',
    login:'<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/>'};
  var tab=function(k,href,en,hi){return '<a href="'+href+'"'+(on===k?' class="on" aria-current="page"':'')+'><svg viewBox="0 0 24 24" aria-hidden="true">'+ic[k]+'</svg>'+sp(en,hi)+'</a>'};
  var d=document.createElement('div');d.className='dock';
  d.innerHTML='<div class="go"><a class="btn-go" href="/book/">'+sp('Start your order','ऑर्डर शुरू करें')+'</a>'+
    '<a class="btn-chat" href="https://wa.me/916280080140?text=Hi%20Laara%27s" aria-label="WhatsApp"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm5.3 14.1c-.2.6-1.3 1.2-1.8 1.2-.5.1-1 .2-3.3-.7-2.8-1.1-4.5-3.9-4.7-4.1-.1-.2-1.1-1.5-1.1-2.9s.7-2.1 1-2.4c.3-.3.6-.3.8-.3h.6c.2 0 .4 0 .6.5l.9 2.1c.1.2.1.4 0 .5l-.3.5-.4.5c-.1.1-.3.3-.1.6.2.3.8 1.3 1.7 2.1 1.2 1 2.1 1.3 2.4 1.5.3.1.5.1.6-.1l.9-1c.2-.3.4-.2.6-.1l2 .9c.3.2.5.2.6.3.1.2.1.8-.1 1.4Z"/></svg></a></div>'+
    '<nav aria-label="Main">'+tab('home','/','Home','होम')+tab('styles','/shop.html','Styles','स्टाइल')+tab('studio','/contact.html','Studio','स्टूडियो')+tab('login','/book/#/account','Login','लॉगिन')+'</nav>';
  if(on==='styles')d.classList.add('no-go');
  B.appendChild(d);B.classList.add('has-dock');
  /* Signed in on /book/ or the shop (flag saved there): show "Hi NAME · My account" instead of "Customer login". */
  var esc=function(x){return String(x).replace(/[&<>"']/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})};
  var who=function(){try{return JSON.parse(localStorage.getItem('laaraSignedIn')||'null')}catch(e){return null}};
  var showUser=function(){
    var u=who(),btn=head&&head.querySelector('.login-btn'),t=d.querySelector('nav a[href="/book/#/account"]');
    var nm=u&&u.name?esc(u.name):'';
    if(btn){btn.classList.toggle('in',!!u);btn.innerHTML=btn.querySelector('svg').outerHTML+(u?sp(nm?'Hi '+nm+' · My account':'My account',nm?'नमस्ते '+nm+' · मेरा खाता':'मेरा खाता'):sp('Customer login','ग्राहक लॉगिन'));btn.title=u&&u.phone?u.phone:''}
    if(t)t.innerHTML=t.querySelector('svg').outerHTML+(u?sp(nm||'Account',nm||'खाता'):sp('Login','लॉगिन'));
    document.querySelectorAll('footer a[href="/book/#/account"]').forEach(function(a){a.textContent=u?'My account':'Customer login'});
  };
  showUser();
  window.addEventListener('storage',function(e){if(e.key==='laaraSignedIn')showUser()});
  window.addEventListener('laaras:user',showUser);
  /* Hide the sticky "Start" button while the page's own main button is on screen (one main action at a time). */
  var hero=document.querySelector('[data-hero-cta]');
  if(hero&&'IntersectionObserver' in window){new IntersectionObserver(function(e){d.classList.toggle('hero-in',e[0].isIntersecting)}).observe(hero)}
})();
