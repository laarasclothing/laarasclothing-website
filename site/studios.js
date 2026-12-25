/* Contact page "Our Studios" table: one row per city from /cities.js (the app's city settings), the chosen city highlighted. */
(function(){
  var ALL=window.LAARAS_CITIES||{},body=document.getElementById('studiosBody');if(!body)return;
  var list=Object.keys(ALL).map(function(k){return ALL[k]}).filter(function(c){return c.status==='live'||c.status==='soon'})
    .sort(function(a,b){return a.status===b.status?0:a.status==='live'?-1:1});
  if(!list.length)return;
  var esc=function(t){return String(t==null?'':t).replace(/[&<>"]/g,function(m){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[m]})};
  var ph=function(p){var d=String(p||'').replace(/\D/g,'').slice(-10);return d.length===10?'+91 '+d.slice(0,5)+' '+d.slice(5):''};
  var h12=function(t){var h=Number(String(t).split(':')[0]);return (h>12?h-12:h)+(h<12?' am':' pm')};
  var td=function(h,v){return '<td data-h="'+h+'"><div>'+v+'</div></td>'};
  body.innerHTML=list.map(function(c){
    var n=esc(c.name&&c.name.en||c.id),s=c.studio;
    if(c.status!=='live'||!s)return '<tr data-city="'+esc(c.id)+'" class="soon">'+td('City','<b>'+n+'</b>')+
      td('Studio address','<i>Coming soon</i>')+td('Contact','<a href="https://wa.me/916280080140">+91 62800 80140</a><br><small>WhatsApp</small>')+
      td('Location','—')+td('Studio hours','—')+'</tr>';
    var hrs=s.hours?s.hours.split('-'):null;
    return '<tr data-city="'+esc(c.id)+'">'+td('City','<b>'+n+'</b>')+
      td('Studio address','<b>'+esc(c.branch||("Laara's Studio ("+n+' Branch)'))+'</b><br>'+esc(s.address))+
      td('Contact',s.phone?'<a href="tel:'+esc(s.phone)+'">'+ph(s.phone)+'</a><br><small>'+esc(c.managerLabel||'Studio Manager')+' (call)</small>':'—')+
      td('Location',c.maps?'<a href="'+esc(c.maps)+'" target="_blank" rel="noopener">Get directions on Google Maps</a>':'—')+
      td('Studio hours',hrs?h12(hrs[0])+' – '+h12(hrs[1])+'<br><small>all days</small>':'—')+'</tr>';
  }).join('');
  function mark(c){[].forEach.call(body.querySelectorAll('tr'),function(r){r.classList.toggle('here',!!c&&r.getAttribute('data-city')===c.id)})}
  mark(window.LAARAS_CITY);window.addEventListener('laaras:city',function(e){mark(e.detail)});
})();
