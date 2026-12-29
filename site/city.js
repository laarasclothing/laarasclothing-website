/* City switch (v2, for the app launch). The city list and every city's details come from /cities.js, which is made from the
   app's own city settings (scripts/sync-from-app.mjs), so a new city or a changed fee shows here the same as in the app.
   Choice kept in localStorage 'city'; ?city=<id> in a link picks it too.

   In the pages:
   - data-cv="<key>" fills the element with that city's value (keys: name, branch, address, managerPhone, managerLabel, hours,
     fees.pickupDelivery, fees.repeatTrial, expressPct, expressMin, commissionPct, advancePct, advanceMin, riderRates.stop …).
     Inside a data-l="hi" span the Hindi value is used where there is one. data-cv-fmt="rs" adds ₹.
   - data-cv-tel="managerPhone" sets a tel: link; data-cv-maps sets the Google Maps link.
   - data-city-show="live" shows only in an open city, "soon" only in a coming-soon city.
   - data-cv-zero="<key>" shows the element only when that value is 0 (or empty); data-cv-pos="<key>" only when it is above 0.
   - Pages can listen for the 'laaras:city' event (detail = the city) and read window.LAARAS_CITY. */
(function(){
  var ALL=window.LAARAS_CITIES||{};
  var LIST=Object.keys(ALL).map(function(k){return ALL[k]}).filter(function(c){return c.status==='live'||c.status==='soon'})
    .sort(function(a,b){return a.status===b.status?0:a.status==='live'?-1:1});
  if(!LIST.length)return;
  var firstLive=(LIST.filter(function(c){return c.status==='live'})[0]||LIST[0]).id;
  var hiOn=function(){return document.body.classList.contains('hi')};
  var phoneText=function(p){var d=String(p||'').replace(/\D/g,'').slice(-10);return d.length===10?'+91 '+d.slice(0,5)+' '+d.slice(5):''};
  var h12=function(t,hi){var h=Number(String(t).split(':')[0]);if(hi)return (h<12?'सुबह ':h<16?'दोपहर ':h<19?'शाम ':'रात ')+(h>12?h-12:h);return (h>12?h-12:h)+(h<12?' am':' pm')};
  var hours=function(c,hi){var s=c.studio&&c.studio.hours;if(!s)return '';var p=s.split('-');return h12(p[0],hi)+' – '+h12(p[1],hi)};
  var get=function(c,key,hi){
    switch(key){
      case 'name':return (c.name&&(hi&&c.name.hi||c.name.en))||c.id;
      case 'branch':return hi?(c.branchHi||'लारा\'ज़ स्टूडियो ('+((c.name&&c.name.hi)||c.id)+' शाखा)'):(c.branch||"Laara's Studio ("+((c.name&&c.name.en)||c.id)+' Branch)');
      case 'address':return c.studio?(hi&&c.addressHi||c.studio.address):'';
      case 'managerPhone':return c.studio?phoneText(c.studio.phone):'';
      case 'managerLabel':return hi?(c.managerLabelHi||'मैनेजर'):(c.managerLabel||'Manager');
      case 'hours':return hours(c,hi);
    }
    return key.split('.').reduce(function(o,k){return o==null?o:o[k]},c);
  };
  var head=document.querySelector('header .wrap')||document.querySelector('header');
  var lang=document.getElementById('langBtn');
  var sel=null;
  if(head){
    sel=document.createElement('select');sel.id='cityPick';sel.className='city';sel.setAttribute('aria-label','City / शहर');
    LIST.forEach(function(c){var o=document.createElement('option');o.value=c.id;o.textContent='📍 '+c.name.en+(c.status==='soon'?' (soon)':'');sel.appendChild(o)});
    if(lang)head.insertBefore(sel,lang);else head.appendChild(sel);
    var ban=document.createElement('div');ban.className='soon-banner';ban.setAttribute('data-city-show','soon');
    ban.innerHTML='<div class="wrap"><b><span data-l="en">Coming soon to <span data-cv="name"></span>.</span><span data-l="hi"><span data-cv="name"></span> में जल्द आ रहे हैं।</span></b> '+
      '<span data-l="en">We are open in '+LIST.filter(function(c){return c.status==='live'}).map(function(c){return c.name.en}).join(', ')+' now. Want to know when we start in <span data-cv="name"></span>?</span>'+
      '<span data-l="hi">अभी हम '+LIST.filter(function(c){return c.status==='live'}).map(function(c){return c.name.hi||c.name.en}).join(', ')+' में खुले हैं। <span data-cv="name"></span> में शुरू होने पर खबर चाहिए?</span> '+
      '<a class="btn" id="soonWa" href="https://wa.me/916280080140"><span data-l="en">Tell me on WhatsApp</span><span data-l="hi">WhatsApp पर बताएं</span></a></div>';
    var hdr=document.querySelector('header');hdr.parentNode.insertBefore(ban,hdr.nextSibling);
  }
  function fill(c){
    document.querySelectorAll('[data-cv]').forEach(function(el){
      var hl=el.closest('[data-l]');var hi=hl?hl.getAttribute('data-l')==='hi':hiOn();
      var v=get(c,el.getAttribute('data-cv'),hi);
      if(v==null||v==='')v=el.getAttribute('data-cv-empty')||'—';
      else if(el.getAttribute('data-cv-fmt')==='rs')v='₹'+v;
      el.textContent=v;
    });
    document.querySelectorAll('[data-cv-zero],[data-cv-pos]').forEach(function(el){
      var z=el.getAttribute('data-cv-zero'),k=z||el.getAttribute('data-cv-pos');var n=Number(get(c,k,false))||0;
      el.hidden=z?n>0:!(n>0);
    });
    document.querySelectorAll('[data-cv-tel]').forEach(function(el){var p=c.studio&&c.studio.phone;if(p)el.href='tel:'+p});
    document.querySelectorAll('[data-cv-maps]').forEach(function(el){if(c.maps)el.href=c.maps});
    var w=document.getElementById('soonWa');if(w)w.href='https://wa.me/916280080140?text='+encodeURIComponent("Please tell me when Laara's starts in "+c.name.en);
  }
  function set(id){
    var c=ALL[id]&&(ALL[id].status==='live'||ALL[id].status==='soon')?ALL[id]:ALL[firstLive];
    var b=document.body;
    LIST.forEach(function(x){b.classList.remove('city-'+x.id)});
    b.classList.add('city-'+c.id);b.classList.toggle('city-soon',c.status!=='live');b.classList.toggle('city-live',c.status==='live');
    if(sel)sel.value=c.id;
    try{localStorage.setItem('city',c.id)}catch(e){}
    window.LAARAS_CITY=c;fill(c);
    try{window.dispatchEvent(new CustomEvent('laaras:city',{detail:c}))}catch(e){}
  }
  var saved=null;try{saved=localStorage.getItem('city')}catch(e){}
  var q=(location.search.match(/[?&]city=(\w+)/)||[])[1];
  set(q&&ALL[q]?q:saved&&ALL[saved]?saved:firstLive);
  if(sel)sel.addEventListener('change',function(){set(sel.value)});
  if(lang)lang.addEventListener('click',function(){setTimeout(function(){fill(window.LAARAS_CITY)},0)});
  window.LAARAS_SET_CITY=set;
})();
