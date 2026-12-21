/* City filter (21 Dec 2026): Bhiwani is open; Tricity is coming soon. Choice kept in localStorage. */
(function(){
  var CITIES=[{id:'bhiwani',en:'📍 Bhiwani'},{id:'tricity',en:'📍 Tricity (soon)'}];
  var head=document.querySelector('header .wrap')||document.querySelector('header');
  var lang=document.getElementById('langBtn');
  if(!head)return;
  var sel=document.createElement('select');sel.id='cityPick';sel.className='city';sel.setAttribute('aria-label','City / शहर');
  CITIES.forEach(function(c){var o=document.createElement('option');o.value=c.id;o.textContent=c.en;sel.appendChild(o)});
  if(lang)head.insertBefore(sel,lang);else head.appendChild(sel);
  var ban=document.createElement('div');ban.className='soon-banner';ban.setAttribute('data-city','tricity');
  ban.innerHTML='<div class="wrap"><b><span data-l="en">Coming soon to Tricity.</span><span data-l="hi">ट्राइसिटी में जल्द आ रहे हैं।</span></b> '+
    '<span data-l="en">We are open in Bhiwani now. Want to know when we start in Tricity?</span><span data-l="hi">अभी हम भिवानी में खुले हैं। ट्राइसिटी में शुरू होने पर खबर चाहिए?</span> '+
    '<a class="btn" href="https://wa.me/916280080140?text='+encodeURIComponent("Please tell me when Laara's starts in Tricity")+'"><span data-l="en">Tell me on WhatsApp</span><span data-l="hi">WhatsApp पर बताएं</span></a></div>';
  var hdr=document.querySelector('header');hdr.parentNode.insertBefore(ban,hdr.nextSibling);
  function set(id){document.body.classList.toggle('city-tricity',id==='tricity');sel.value=id;try{localStorage.setItem('city',id)}catch(e){}}
  var saved=null;try{saved=localStorage.getItem('city')}catch(e){}
  var q=(location.search.match(/[?&]city=(\w+)/)||[])[1];
  set(q==='tricity'||q==='bhiwani'?q:(saved==='tricity'?'tricity':'bhiwani'));
  sel.addEventListener('change',function(){set(sel.value)});
})();
