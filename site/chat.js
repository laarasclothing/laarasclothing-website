/* Live chat box (28 Dec 2026, Lalit). A "Chat" button on the public pages: the customer types, the assistant answers at
   once from the same facts as the WhatsApp bot, and the Studio Manager can take over in the same chat from the app
   (Customer chats). The server side is the app's liveChat function; the wording matches the app's live-chat screen.
   Firebase loads only when the chat is opened, or when this browser had a chat in the last 7 days (to show a new reply). */
(function(){
  var B=document.body;if(document.querySelector('.lc-btn'))return;
  var T={
    en:{chat:'Chat',title:'Chat with us',close:'Close chat',hello:'Hello! Ask me about prices, designs, pickup, trial or your order. Our Studio Manager can join too.',
      note:"Quick answers come from Laara's Assistant. It is automatic and may make mistakes. For anything important, tap Talk to the Studio.",
      ph:'Type your message',send:'Send',typing:'Typing…',human:'Talk to the Studio',wa:'Continue on WhatsApp',bot:"Laara's Assistant",staff:'Studio Manager',
      ask:['How much does stitching cost?','How many days does it take?','How do you take measurements?'],
      lt:'Connect to the Studio Manager',ls:'Choose your city. Your name and number are optional, but with them the Studio Manager can also call or WhatsApp you.',city:'Your city',soon:'coming soon',name:'Your name',phone:'Mobile number',save:'Connect me',badCity:'Choose your city.',
      sendFailed:'Not sent. Check your internet and try again.',dailyLimit:"You have reached today's chat limit. Please WhatsApp us.",badPhone:'Enter a 10-digit mobile number.',loading:'Opening chat…',privacy:'Privacy policy'},
    hi:{chat:'चैट',title:'हमसे चैट करें',close:'चैट बंद करें',hello:'नमस्ते! दाम, डिज़ाइन, पिकअप, ट्रायल या अपने ऑर्डर के बारे में पूछें। ज़रूरत हो तो स्टूडियो मैनेजर भी जवाब देंगे।',
      note:"तुरंत जवाब Laara's Assistant देता है। यह ऑटोमैटिक है, इसमें गलती हो सकती है। ज़रूरी बात के लिए 'स्टूडियो से बात करें' दबाएँ।",
      ph:'अपना संदेश लिखें',send:'भेजें',typing:'लिख रहे हैं…',human:'स्टूडियो से बात करें',wa:'WhatsApp पर जारी रखें',bot:"Laara's Assistant",staff:'स्टूडियो मैनेजर',
      ask:['सिलाई के दाम क्या हैं?','कितने दिन लगते हैं?','नाप कैसे लेते हैं?'],
      lt:'स्टूडियो मैनेजर से जुड़ें',ls:'अपना शहर चुनें। नाम और नंबर देना ज़रूरी नहीं, पर देने से स्टूडियो मैनेजर आपको फ़ोन या WhatsApp भी कर सकेंगे।',city:'आपका शहर',soon:'जल्द आ रहा है',name:'आपका नाम',phone:'मोबाइल नंबर',save:'जोड़ें',badCity:'अपना शहर चुनें।',
      sendFailed:'संदेश नहीं गया। इंटरनेट देखकर फिर कोशिश करें।',dailyLimit:'आज की चैट सीमा पूरी हो गई। कृपया WhatsApp करें।',badPhone:'10 अंकों का मोबाइल नंबर लिखें।',loading:'चैट खुल रही है…',privacy:'प्राइवेसी पॉलिसी'}
  };
  var lang=function(){return B.classList.contains('hi')?'hi':'en'},t=function(k){return T[lang()][k]};
  var esc=function(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})};
  var linked=function(s){return esc(s).replace(/https:\/\/laarasclothing\.in\/[\w\-\/.#]*/g,function(u){return '<a href="'+u+'">'+u.replace('https://','')+'</a>'}).replace(/\n/g,'<br>')};
  var cities=function(){var a=window.LAARAS_CITIES||{};return Object.keys(a).map(function(k){return a[k]}).filter(function(c){return c.status==='live'||c.status==='soon'}).sort(function(x,y){return (x.status==='live'?0:1)-(y.status==='live'?0:1)})};
  var STORE='laaraChat',WEEK=7*864e5;
  var mem=function(){try{return JSON.parse(localStorage.getItem(STORE)||'null')||{}}catch(e){return {}}};
  var keep=function(x){try{localStorage.setItem(STORE,JSON.stringify(Object.assign(mem(),x)))}catch(e){}};
  var F=null,booting=null,unsub=null,subUid=null;
  var S={open:false,msgs:[],busy:false,pend:null,err:'',leave:false,ready:false};
  var ICON='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 8.6 8.6 0 0 1-3.8-.9L3 21l1.9-5.1a8.4 8.4 0 0 1-1.4-4.4A8.5 8.5 0 0 1 12 3a8.4 8.4 0 0 1 9 8.5Z"/></svg>';

  var btn=document.createElement('button');btn.type='button';btn.className='lc-btn';btn.setAttribute('aria-haspopup','dialog');
  var box=document.createElement('div');box.className='lc-box';box.hidden=true;box.setAttribute('role','dialog');
  box.innerHTML='<div class="lc-head"><b></b><button type="button" class="lc-x">×</button></div><div class="lc-log" role="log" aria-live="polite" tabindex="0"></div>'+
    '<p class="lc-err" role="alert"></p><button type="button" class="lc-human"></button>'+
    '<form class="lc-bar"><input type="text" maxlength="500" autocomplete="off" enterkeyhint="send"><button type="submit" class="lc-send"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg></button></form>';
  B.appendChild(btn);B.appendChild(box);
  var q=function(s){return box.querySelector(s)},log=q('.lc-log'),input=q('.lc-bar input');

  var unseen=function(){var seen=mem().seen||0;return S.msgs.filter(function(m){return m.by==='staff'&&m.at>seen}).length};
  function labels(){
    var n=S.open?0:unseen();
    btn.innerHTML=ICON+'<span>'+t('chat')+'</span>'+(n?'<i>'+n+'</i>':'');btn.setAttribute('aria-expanded',String(S.open));
    q('.lc-head b').textContent=t('title');box.setAttribute('aria-label',t('title'));q('.lc-x').setAttribute('aria-label',t('close'));
    q('.lc-human').textContent=t('human');input.placeholder=t('ph');input.setAttribute('aria-label',t('ph'));q('.lc-send').setAttribute('aria-label',t('send'));
  }
  var bub=function(cls,who,html){return '<div class="lc-b '+cls+'">'+(who?'<small>'+esc(who)+'</small>':'')+html+'</div>'};
  function draw(){
    labels();if(!S.open)return;
    var f=log.querySelector('.lc-leave'),old=f?{c:f.elements.city.value,n:f.elements.name?f.elements.name.value:'',p:f.elements.phone?f.elements.phone.value:''}:null; /* keep what is typed in the form */
    var h='<p class="lc-note">'+esc(t('note'))+' <a href="/privacy.html">'+esc(t('privacy'))+'</a></p>'+bub('them','',esc(t('hello')));
    if(!S.msgs.length&&!S.pend&&!S.leave)h+=T[lang()].ask.map(function(a){return '<button type="button" class="lc-ask">'+esc(a)+'</button>'}).join('');
    h+=S.msgs.map(function(m){return m.dir==='in'?bub('me','',linked(m.text)):bub(m.by==='staff'?'staff':'them',t(m.by==='staff'?'staff':'bot'),linked(m.text))}).join('');
    if(S.pend&&!S.msgs.some(function(m){return m.dir==='in'&&m.at>S.pend.after}))h+=bub('me wait','',esc(S.pend.text));
    if(S.busy)h+='<p class="lc-typing">'+esc(t('typing'))+'</p>';
    if(S.leave){ /* Talk to the Studio: the city decides which Studio Manager gets the chat */
      var guest=!(F&&F.auth.currentUser&&!F.auth.currentUser.isAnonymous),now=old?old.c:(window.LAARAS_CITY||{}).id;
      h+='<form class="lc-leave"><b>'+esc(t('lt'))+'</b>'+(guest?'<p>'+esc(t('ls'))+'</p>':'')+'<label>'+esc(t('city'))+'<select name="city">'+cities().map(function(c){
        return '<option value="'+esc(c.id)+'"'+(c.id===now?' selected':'')+'>'+esc((c.name&&(c.name[lang()]||c.name.en))||c.id)+(c.status==='live'?'':' ('+esc(t('soon'))+')')+'</option>'}).join('')+'</select></label>'+
        (guest?'<input name="name" maxlength="60" autocomplete="name" placeholder="'+esc(t('name'))+'" aria-label="'+esc(t('name'))+'"><input name="phone" type="tel" maxlength="20" autocomplete="tel" placeholder="'+esc(t('phone'))+'" aria-label="'+esc(t('phone'))+'">':'')+'<button type="submit">'+esc(t('save'))+'</button></form>';
    }
    var foc=document.activeElement&&log.contains(document.activeElement)?document.activeElement.name:null;
    log.innerHTML=h;
    if(old&&S.leave){var g=log.querySelector('.lc-leave');if(g.elements.name){g.elements.name.value=old.n;g.elements.phone.value=old.p}if(foc&&g.elements[foc])g.elements[foc].focus()}
    log.scrollTop=log.scrollHeight;
    q('.lc-err').innerHTML=S.err?esc(t(S.err))+(S.err==='badPhone'||S.err==='badCity'?'':' <a href="https://wa.me/916280080140" target="_blank" rel="noopener">'+esc(t('wa'))+'</a>'):'';
    var last=S.msgs[S.msgs.length-1];if(last)keep({seen:last.at,at:last.at});
  }

  /* ---- Firebase: the same project, functions and session as /book/ and the shop ---- */
  function boot(){
    if(!booting)booting=Promise.all([import('/book/fb.js'),import('/studio/config.js')]).then(function(x){
      var fb=x[0],cfg=x[1],app=fb.initializeApp(cfg.firebaseConfig);
      F={fb:fb,auth:fb.getAuth(app),db:fb.getFirestore(app),fns:fb.getFunctions(app,cfg.REGION)};
      fb.onAuthStateChanged(F.auth,function(u){watch(u)});
      return F.auth.authStateReady();
    }).catch(function(e){booting=null;throw e});
    return booting;
  }
  function watch(u){
    if(u&&subUid===u.uid)return;
    if(unsub){unsub();unsub=null}
    subUid=u?u.uid:null;S.msgs=[];if(!u){draw();return}
    if(!u.isAnonymous){S.leave=false;var k=mem().key;if(k)call({act:'link',key:k}).then(function(){keep({key:null})}).catch(function(){})}
    var fb=F.fb;
    unsub=fb.onSnapshot(fb.query(fb.collection(F.db,'liveChats',u.uid,'msgs'),fb.orderBy('at','desc'),fb.limit(80)),function(s){
      S.msgs=s.docs.map(function(d){return d.data()}).reverse();draw();
    },function(){});
  }
  var starting=null;
  function session(){ /* one sign-in at a time: opening the chat and tapping a question at once must not make two guests */
    if(!starting)starting=signIn().then(function(u){starting=null;return u},function(e){starting=null;throw e});
    return starting;
  }
  function signIn(){ /* the booking pages start their own guest session: give them a moment before starting one here */
    return boot().then(function(){
      if(F.auth.currentUser)return F.auth.currentUser;
      var own=/^\/(book|shop)/.test(location.pathname)?3000:0,at=Date.now();
      return new Promise(function(ok,no){(function look(){
        if(F.auth.currentUser)return ok(F.auth.currentUser);
        if(Date.now()-at<own)return setTimeout(look,150);
        F.fb.signInAnonymously(F.auth).then(function(r){ok(r.user)},no);
      })()});
    });
  }
  function call(d){
    var city=(window.LAARAS_CITY&&window.LAARAS_CITY.id)||undefined;
    return F.fb.httpsCallable(F.fns,'liveChat')(Object.assign({via:'web',lang:lang(),cityId:city,msgId:Date.now()+Math.random().toString(36).slice(2,8)},d)).then(function(r){return r.data});
  }
  function run(d){
    if(S.busy)return Promise.resolve(false);
    S.busy=true;S.err='';draw();
    return session().then(function(){return call(d)}).then(function(r){
      var guest=F.auth.currentUser&&F.auth.currentUser.isAnonymous;
      keep(guest&&r.key?{key:r.key,at:Date.now()}:{at:Date.now()});
      if(r.form)S.leave=true;
      return true;
    }).catch(function(e){S.err=/dailyLimit/.test(e&&e.message)?'dailyLimit':/phone/.test(e&&e.message)?'badPhone':'sendFailed';return false})
      .then(function(ok){S.busy=false;S.pend=null;draw();return ok});
  }
  function send(v){
    v=String(v||'').trim();if(!v||S.busy)return;
    input.value='';S.pend={text:v,after:S.msgs.length?S.msgs[S.msgs.length-1].at:0};
    run({act:'send',text:v}).then(function(ok){if(!ok&&!input.value)input.value=v});
  }
  function toggle(on){
    S.open=on;box.hidden=!on;btn.classList.toggle('open',on);B.classList.toggle('lc-open',on);draw();
    if(on){session().catch(function(){S.err='sendFailed';draw()});input.focus()}else btn.focus();
  }
  btn.addEventListener('click',function(){toggle(!S.open)});
  q('.lc-x').addEventListener('click',function(){toggle(false)});
  document.addEventListener('keydown',function(e){if(e.key==='Escape'&&S.open)toggle(false)});
  q('.lc-bar').addEventListener('submit',function(e){e.preventDefault();send(input.value)});
  q('.lc-human').addEventListener('click',function(){S.err='';S.leave=true;draw()});
  log.addEventListener('click',function(e){var a=e.target.closest('.lc-ask');if(a)send(a.textContent)});
  log.addEventListener('submit',function(e){e.preventDefault();var f=e.target.elements,raw=f.phone?f.phone.value.trim():'',p=raw.replace(/\D/g,'').replace(/^(?:0|91)(?=\d{10}$)/,'');
    if(!f.city.value){S.err='badCity';draw();return}
    if(raw&&!/^[6-9]\d{9}$/.test(p)){S.err='badPhone';draw();return}
    var d={act:'human',pick:true,cityId:f.city.value};if(f.name&&f.name.value.trim())d.name=f.name.value;if(raw)d.phone=p;
    run(d).then(function(ok){if(ok){S.leave=false;draw()}})});
  new MutationObserver(function(){if(T.now!==lang()){T.now=lang();draw()}}).observe(B,{attributes:true,attributeFilter:['class']});
  T.now=lang();labels();
  if(mem().at&&Date.now()-mem().at<WEEK)setTimeout(function(){boot().catch(function(){})},2500); /* a reply since the last visit shows as a number on the button */
})();
