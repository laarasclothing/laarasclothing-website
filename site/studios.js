/* Contact page "Our Studios": one card per city from /cities.js (the app's city settings), each with its own
   contact and Google Maps directions. The city chosen in the header is highlighted and listed first. */
(function(){
  var ALL=window.LAARAS_CITIES||{},box=document.getElementById('studiosBody');if(!box)return;
  var list=Object.keys(ALL).map(function(k){return ALL[k]}).filter(function(c){return c.status==='live'||c.status==='soon'});
  if(!list.length)return;
  var esc=function(t){return String(t==null?'':t).replace(/[&<>"]/g,function(m){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[m]})};
  var ph=function(p){var d=String(p||'').replace(/\D/g,'').slice(-10);return d.length===10?'+91 '+d.slice(0,5)+' '+d.slice(5):''};
  var h12=function(t){var h=Number(String(t).split(':')[0]);return (h>12?h-12:h)+(h<12?' am':' pm')};
  var row=function(k,v){return '<div class="row"><span>'+k+'</span><div>'+v+'</div></div>'};
  function card(c){
    var n=esc(c.name&&c.name.en||c.id),s=c.studio,live=c.status==='live'&&s;
    if(!live)return '<div class="rv-sc" data-city="'+esc(c.id)+'"><div class="hd">'+n+' <span class="rv-tag s">Coming soon</span></div>'+
      row('Studio address','<i>Coming soon</i>')+row('Contact','<a href="https://wa.me/916280080140">+91 62800 80140</a> <small>(WhatsApp, 24×7)</small>')+
      row('Location','—')+row('Studio hours','—')+'</div>';
    var hrs=s.hours?s.hours.split('-'):null;
    return '<div class="rv-sc" data-city="'+esc(c.id)+'"><div class="hd">'+n+' <span class="rv-tag">Open</span></div>'+
      row('Studio address','<b>'+esc(c.branch||("Laara's Studio ("+n+' Branch)'))+'</b><br>'+esc(s.address))+
      row('Contact',s.phone?'<a href="tel:'+esc(s.phone)+'">'+ph(s.phone)+'</a> <small>('+esc(c.managerLabel||'Studio Manager')+' · call)</small>':'—')+
      row('Location',c.maps?'<a href="'+esc(c.maps)+'" target="_blank" rel="noopener">Get directions on Google Maps</a>':'—')+
      row('Studio hours',hrs?h12(hrs[0])+' – '+h12(hrs[1])+', all days':'—')+'</div>';
  }
  function draw(cur){
    var l=list.slice().sort(function(a,b){
      if(cur&&a.id===cur.id)return -1;if(cur&&b.id===cur.id)return 1;
      return a.status===b.status?0:a.status==='live'?-1:1});
    box.innerHTML=l.map(card).join('');
    [].forEach.call(box.children,function(el){el.classList.toggle('here',!!cur&&el.getAttribute('data-city')===cur.id)});
  }
  draw(window.LAARAS_CITY);window.addEventListener('laaras:city',function(e){draw(e.detail)});
})();
