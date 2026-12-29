(()=>{function P(n){let[e,t]=n.split(":");return Number((Number(e)*60+Number(t)).toFixed(2))}function H(n,e,t=!1){if(!e.length)return[];let r=e[0].start,o=t||n>1&&r<n-.2;return e.map(s=>({text:s.text,start:o?n+s.start:s.start,duration:s.duration}))}function F(n){let e=[];try{let t=n.split(`
`);for(let r of t){let o=[...r.matchAll(/\[(\d{1,3}:\d{1,2}(?:\.\d{1,3})?)\]/g)];if(!o.length)continue;let s=o[o.length-1],i=r.slice(s.index+s[0].length).trim();if(i)for(let a of o)e.push({time:P(a[1]),text:i})}}catch(t){console.error("[Taskbar Lyrics] \u6B4C\u8BCD\u89E3\u6790\u5931\u8D25:",t)}return e.sort((t,r)=>t.time-r.time)}var dt=/[\u3400-\u9fff\u3040-\u30ff\uac00-\ud7af]/;function D(n,e,t,r){let o=e.match(/ +$/)?.[0]??"",s=Array.from(e.slice(0,e.length-o.length));if(s.length<=1||r<=0||!dt.test(e)){n.push({text:e,start:t,duration:r});return}let i=r/s.length;for(let a=0;a<s.length;a++)n.push({text:a===s.length-1?s[a]+o:s[a],start:t+i*a,duration:i})}function $(n){let e=[];for(let t of n){let r=t.text.replace(/ +/g," "),o=e.length>0&&e[e.length-1].text.endsWith(" ");(!e.length||o)&&(r=r.replace(/^ +/,"")),r&&e.push({...t,text:r})}for(;e.length;){let t=e[e.length-1],r=t.text.replace(/ +$/,"");if(r){t.text=r;break}e.pop()}return e}function ut(n){let e=new Map;if(!n)return e;for(let t of n.split(`
`)){let r=t.trim();if(!r)continue;let o=r.match(/\[(\d{1,3}):(\d{1,2}(?:\.\d{1,3})?)\]/);if(!o)continue;let s=P(`${o[1]}:${o[2]}`),i=r.slice(o.index+o[0].length),a=[],c=[],l=[...i.matchAll(/\((\d+),(\d+),\d+\)/g)];if(l.length){for(let d=0;d<l.length;d++){let f=l[d].index+l[d][0].length,h=d+1<l.length?l[d+1].index:i.length,b=i.slice(f,h);b.trim()&&D(a,b,Number(l[d][1])/1e3,Number(l[d][2])/1e3)}c=$(H(s,a,!0))}else{let d=[...i.matchAll(/<(\d{1,3}):(\d{1,2}(?:\.\d{1,3})?)>/g)];for(let f=0;f<d.length;f++){let h=P(`${d[f][1]}:${d[f][2]}`),b=f+1<d.length?P(`${d[f+1][1]}:${d[f+1][2]}`):h,w=d[f].index+d[f][0].length,C=f+1<d.length?d[f+1].index:i.length,m=i.slice(w,C);m.trim()&&D(a,m,h,Math.max(0,b-h))}c=$(H(s,a,!1))}c.length&&e.set(s,c)}return e}function ft(n,e){let t=0;return n.map(r=>{for(;t+1<e.length&&Math.abs(e[t+1].time-r.time)<=Math.abs(e[t].time-r.time);)t++;let o=e[t];return{time:r.time,text:r.text,translation:o&&Math.abs(o.time-r.time)<=.75?o.text:""}})}async function X(n,e,t){let r;for(let o=0;o<2;o++){let s=new AbortController,i=()=>s.abort(),a=setTimeout(i,8e3);e?.addEventListener("abort",i,{once:!0});try{let c=await fetch(n,{...t,credentials:"include",signal:s.signal});if(!c.ok)throw new Error(`\u8BF7\u6C42\u5931\u8D25: ${c.status} ${c.statusText}`);return await c.json()}catch(c){if(r=c,e?.aborted)throw c}finally{clearTimeout(a),e?.removeEventListener("abort",i)}}throw r??new Error("\u8BF7\u6C42\u5931\u8D25")}async function mt(n,e){let r=`${globalThis.APP_CONF?.domain??"https://music.163.com"}/api/song/lyric/v1?tv=0&lv=0&rv=0&kv=0&yv=0&ytv=0&yrv=0&cp=false&id=${n}`;return X(r,e)}function V(n){let e=new Map;if(!n)return e;for(let t of n.split(`
`)){let r=t.trim();if(!r)continue;let o=r.match(/^\[(\d+),\d+\]/);if(!o)continue;let i=Number(o[1])/1e3,a=r.slice(o[0].length),c=[...a.matchAll(/\((\d+),(\d+),\d+\)/g)];if(!c.length)continue;let l=[];for(let f=0;f<c.length;f++){let h=c[f].index+c[f][0].length,b=f+1<c.length?c[f+1].index:a.length,w=a.slice(h,b);w.trim()&&D(l,w,Number(c[f][1])/1e3,Number(c[f][2])/1e3)}let d=$(H(i,l));d.length&&e.set(i,d)}return e}async function gt(n,e){try{let t=await mt(n,e),r=V(t.yrc?.lyric??""),o=new Map(r),s=ut(t.yrc?.lyric??"");for(let[l,d]of s)o.has(l)||o.set(l,d);let i=V(t.klyric?.lyric??"");for(let[l,d]of i)o.has(l)||o.set(l,d);if(o.size>0){let l=F(t.tlyric?.lyric??""),d=[];for(let[f,h]of o){let b=h.map(C=>C.text).join("");if(!b.trim())continue;let w="";for(let C of l)if(Math.abs(C.time-f)<=.6){w=C.text;break}d.push({time:f,text:b,translation:w,words:h})}return d.sort((f,h)=>f.time-h.time),d}let a=F(t.lrc?.lyric??""),c=F(t.tlyric?.lyric??"");return ft(a,c)}catch(t){return console.error("[Taskbar Lyrics] \u83B7\u53D6\u6B4C\u8BCD\u5931\u8D25:",t),[]}}async function ht(n,e){try{let t=await X(`https://music.163.com/api/song/detail?ids=[${n}]`,e);return{name:t.songs[0].name,artists:t.songs[0].artists?.map(r=>r.name).join(" / ")}}catch(t){return console.error("[Taskbar Lyrics] \u83B7\u53D6\u6B4C\u66F2\u8BE6\u60C5\u5931\u8D25:",t),{name:"\u672A\u77E5\u6B4C\u66F2",artists:"\u672A\u77E5\u6B4C\u624B"}}}function Y(n,e){for(let t of e){let r=n?.[t];if(typeof r=="number"&&Number.isFinite(r))return r}}function pt(n,e){return(e!==void 0&&e>0?e>3600:n>3600)?n/1e3:n}function R(n,e,t){let r=String(n??"").match(/^\d+/);if(r){let i=Number(r[0]);if(Number.isFinite(i))return i}let o=[e,...t??[]];for(let i of o){let a=[i?.songId,i?.id,i?.song?.id,i?.track?.id,i?.currentSongId,typeof i=="string"?i.match(/\d+/)?.[0]:void 0];for(let c of a){let l=Number(c);if(Number.isFinite(l)&&l>0)return l}}let s=String(n??"").match(/\d+/);if(s){let i=Number(s[0]);if(Number.isFinite(i))return i}}var O=class{constructor(e){this.timer=null;this.wordTimer=null;this.currentLyric=[];this.hasTranslation=!1;this.lastIndex=-1;this.lastActiveKey="-1";this.lastSongId=null;this.currentPlayId=null;this.lastTime=-1;this.anchorPerf=0;this.lastProgressEmit=0;this.awaitingFirstProgress=!1;this.duration=0;this.isPlaying=!0;this.seekPending=!1;this.seekSuppressIndex=-1;this.loadGeneration=0;this.loadController=null;this.channelHooked=!1;this.hookTimer=null;this.hookAttempts=0;this.callback=e}start(){this.stop(),this.seekPending=!1,this.seekSuppressIndex=-1,this.isPlaying=!0,this.anchorPerf=performance.now(),this.channelHooked||this.tryHookChannel(),this.channelHooked||(this.hookAttempts=0,this.hookTimer=window.setInterval(()=>{if(this.tryHookChannel()){this.clearHookTimer();return}this.hookAttempts++,this.hookAttempts>=10&&(this.clearHookTimer(),this.timer===null&&(this.tick(),this.timer=window.setInterval(()=>{if(this.channelHooked){this.timer!==null&&(clearInterval(this.timer),this.timer=null);return}this.tick()},200)))},300)),this.wordTimer=window.setInterval(()=>{let e=this.getCurrentTime();this.isLoaded()&&e>=0&&this.emit(e)},50)}clearHookTimer(){this.hookTimer!==null&&(clearInterval(this.hookTimer),this.hookTimer=null)}stop(){this.clearHookTimer(),this.timer!==null&&(clearInterval(this.timer),this.timer=null),this.wordTimer!==null&&(clearInterval(this.wordTimer),this.wordTimer=null)}tryHookChannel(){try{let e=globalThis.channel;return typeof e>"u"||typeof e?.registerCall!="function"?!1:(e.registerCall("audioplayer.onLoad",(...t)=>{this.onChannelLoad(t[0],t[1],t)}),e.registerCall("audioplayer.onPlayProgress",(...t)=>{this.isCurrentPlay(t[0])&&this.onChannelProgress(t[1],t[0])}),e.registerCall("audioplayer.onSeek",(...t)=>{this.isCurrentPlay(t[0])&&this.onChannelSeek(t[3])}),e.registerCall("audioplayer.onPlayState",(...t)=>{this.isCurrentPlay(t[0])&&this.onChannelPlayState(t[2])}),this.channelHooked=!0,!0)}catch(e){return console.warn("[Taskbar Lyrics] \u6CE8\u518C channel \u4E8B\u4EF6\u5931\u8D25:",e),!1}}onChannelLoad(e,t,r){try{this.activatePlay(e,t,r,0,!1)}catch(o){console.error("[Taskbar Lyrics] onChannelLoad \u51FA\u9519:",o)}}activatePlay(e,t,r,o,s){let i=R(e,t,r);if(i===void 0||i===this.lastSongId)return;let a=Number(t?.duration);this.lastSongId=i,this.currentPlayId=e==null?null:String(e),this.duration=Number.isFinite(a)&&a>0?a:0,this.lastIndex=-1,this.lastActiveKey="-1",this.lastTime=o,this.anchorPerf=performance.now(),this.isPlaying=!0,this.seekPending=!1,this.seekSuppressIndex=-1,this.awaitingFirstProgress=!s,this.currentLyric=[],this.loadLyric(i,"\u52A0\u8F7D\u4E2D...","")}isCurrentPlay(e){if(this.currentPlayId===null||e===void 0||e===null||String(e)===this.currentPlayId)return!0;if(this.lastSongId!==null){let t=R(e,null);return t!==void 0&&t===this.lastSongId}return!1}markSeek(){this.seekPending=!0,this.lastActiveKey="-1"}setProgressAnchor(e){if(this.awaitingFirstProgress){this.awaitingFirstProgress=!1,this.lastTime=e,this.anchorPerf=performance.now();return}let t=e-this.lastTime;this.lastTime>=0&&t>-.25&&t<.05||(this.lastTime>=0&&(t<=-.25||t>2)&&this.markSeek(),this.lastTime=e,this.anchorPerf=performance.now())}getCurrentTime(){if(this.lastTime<0)return-1;if(!this.isPlaying)return this.lastTime;let e=Math.max(0,(performance.now()-this.anchorPerf)/1e3),t=this.lastTime+Math.min(e,1.5);return this.duration>0&&t>this.duration&&(t=this.duration),t}onChannelSeek(e){try{let t=Number(e);if(!Number.isFinite(t))return;let r=t>3600?t/1e3:t;this.markSeek(),this.lastTime=r,this.anchorPerf=performance.now()}catch(t){console.error("[Taskbar Lyrics] onChannelSeek \u51FA\u9519:",t)}}onChannelPlayState(e){try{let t=this.getCurrentTime(),r=Number(e)===1;this.isPlaying&&!r&&t>=0&&(this.lastTime=t),this.isPlaying=r,this.anchorPerf=performance.now()}catch(t){console.error("[Taskbar Lyrics] onChannelPlayState \u51FA\u9519:",t)}}onChannelProgress(e,t){try{let r=Number(e);if(!Number.isFinite(r))return;let o=r>3600?r/1e3:r;if(t!=null){let i=R(t,null);i!==void 0&&i!==this.lastSongId&&this.activatePlay(t,null,void 0,o,!0)}this.setProgressAnchor(o);let s=performance.now();this.isLoaded()&&s-this.lastProgressEmit>=30&&(this.lastProgressEmit=s,this.emit(this.getCurrentTime()))}catch(r){console.error("[Taskbar Lyrics] onChannelProgress \u51FA\u9519:",r)}}isLoaded(){return this.currentLyric.length>0}getPlaying(){try{let e=betterncm.ncm.getPlayingSong(),t=e?.data??e;if(!t||t.id===void 0||t.id===null)return null;let r=Y(t,["duration","length","totalTime","allTime"])??0,o=Y(t,["playTime","playedTime","currentTime","time","position","progress","current"])??0,s=Array.isArray(t.artists)?t.artists.map(i=>i?.name??i).join(" / "):String(t.artists??t.artist??"");return{id:Number(t.id),name:String(t.name??"\u672A\u77E5\u6B4C\u66F2"),artists:s||"\u672A\u77E5\u6B4C\u624B",time:pt(o,r||void 0)}}catch(e){return console.error("[Taskbar Lyrics] \u83B7\u53D6\u64AD\u653E\u72B6\u6001\u5931\u8D25:",e),null}}async tick(){let e=this.getPlaying();if(!e){this.lastSongId!==null&&(this.lastSongId=null,this.lastIndex=-1,this.currentLyric=[],this.callback?.([],-1,!1));return}this.setProgressAnchor(e.time),e.id!==this.lastSongId&&(this.lastSongId=e.id,this.currentPlayId=null,this.lastIndex=-1,this.lastActiveKey="-1",this.seekPending=!1,this.seekSuppressIndex=-1,this.currentLyric=[],this.loadLyric(e.id,e.name,e.artists)),this.emit(this.getCurrentTime())}async loadLyric(e,t,r){this.loadController?.abort();let o=new AbortController,s=++this.loadGeneration;this.loadController=o,this.currentLyric=[{time:-1,text:t||"\u52A0\u8F7D\u4E2D...",translation:r}],this.hasTranslation=!1,this.lastIndex=0,this.callback?.(this.currentLyric,0,!1);try{let[i,a]=await Promise.all([ht(e,o.signal),gt(e,o.signal)]);if(s!==this.loadGeneration)return;let c={time:-1,text:i.name,translation:i.artists};this.currentLyric=[c,...a],this.hasTranslation=a.some(l=>l.translation?.trim()),this.emit(this.getCurrentTime(),!0)}catch(i){if(s!==this.loadGeneration)return;console.error("[Taskbar Lyrics] \u52A0\u8F7D\u6B4C\u8BCD\u51FA\u9519:",i),this.currentLyric=[{time:-1,text:t||"\u52A0\u8F7D\u5931\u8D25",translation:r||String(i)}],this.hasTranslation=!1,this.lastIndex=0,this.callback?.(this.currentLyric,0,!1)}finally{s===this.loadGeneration&&(this.loadController=null)}}computeActive(e,t){if(!e.words?.length||!e.text.length)return;let r=e.words,o=0,s=r.length;for(;o<s;){let m=o+s>>1;r[m].start<=t?o=m+1:s=m}let i=Math.max(0,o-1),a=m=>{let p=r[m],A=r[m+1]?.start,T=p.duration>0?p.duration:(A??p.start+.5)-p.start;return T<=0?1:Math.max(0,Math.min(1,(t-p.start)/T))},c=r.map(m=>m.text).join(""),l=m=>r[m].text.length||1;if(c===e.text){let m=0;for(let p=0;p<i;p++)m+=l(p);return{offset:m,length:l(i),progress:a(i)}}let d=(m,p)=>{let A=e.text.indexOf(m,p);if(A>=0)return{offset:A,length:m.length};let T=m.trim();if(T.length&&T!==m){let j=e.text.indexOf(T,p);if(j>=0)return{offset:j,length:T.length}}},f=0;for(let m=0;m<i;m++){let p=d(r[m].text,f);if(!p)break;f=p.offset+p.length}let h=d(r[i].text,f);if(h)return{...h,progress:a(i)};let b=r.length>1?i/r.length:0,w=Math.floor(e.text.length*b),C=Math.max(1,Math.min(e.text.length-w,l(i)));return{offset:w,length:C,progress:a(i)}}emit(e,t=!1){if(this.currentLyric.length<=1)return;let r=0,o=this.currentLyric.length;for(;r<o;){let d=Math.floor((r+o)/2);this.currentLyric[d].time<=e?r=d+1:o=d}let s=Math.max(0,r-1),i=this.computeActive(this.currentLyric[s],e);this.seekPending&&(this.seekSuppressIndex=s,this.seekPending=!1);let a=i;this.seekSuppressIndex===s?a=void 0:this.seekSuppressIndex>=0&&(this.seekSuppressIndex=-1);let c=a?Math.round((a.progress??0)*24):-1,l=a?`${a.offset}:${a.length}:${c}`:"-1";(t||s!==this.lastIndex||l!==this.lastActiveKey)&&(this.lastIndex=s,this.lastActiveKey=l,this.callback?.(this.currentLyric,s,this.hasTranslation,a))}};var E=Object.freeze({LEADING:0,TRAILING:1,CENTER:2,JUSTIFIED:3}),x=Object.freeze({THIN:100,EXTRA_LIGHT:200,LIGHT:300,NORMAL:400,MEDIUM:500,SEMI_BOLD:600,BOLD:700,EXTRA_BOLD:800,BLACK:900}),N=Object.freeze({NORMAL:0,OBLIQUE:1,ITALIC:2}),S=Object.freeze({AUTO:0,LEFT:1,CENTER:2,RIGHT:3}),g=Object.freeze({NONE:0,GRADIENT_COVER:2,OUTLINE_CHARACTER:3,OUTLINE_COVER:4,SCALE_SHADOW_CHARACTER:5,SCALE_SHADOW_COVER:6}),k={font_family:"Microsoft YaHei UI",margin_left:0,margin_right:0,line_spacing:0,karaoke_effect:g.GRADIENT_COVER,window_alignment:S.LEFT,color_primary:4294967295,size_primary:18,underline_primary:!1,strikethrough_primary:!1,weight_primary:x.NORMAL,slope_primary:N.NORMAL,align_primary:E.CENTER,color_secondary:4294967295,size_secondary:14,underline_secondary:!1,strikethrough_secondary:!1,weight_secondary:x.NORMAL,slope_secondary:N.NORMAL,align_secondary:E.CENTER};function z(n){return plugin.getConfig(n,k[n])}var J="taskbar_lyrics_config",Q=!1;async function yt(){try{let n=await betterncm.app.readConfig(J,"");if(n){let e=JSON.parse(n);if(e&&typeof e=="object")return e}}catch(n){console.error("[Taskbar Lyrics] \u8BFB\u53D6\u6587\u4EF6\u914D\u7F6E\u5931\u8D25:",n)}return null}function q(){if(!Q)return;let n={};for(let e of Object.keys(k))n[e]=z(e);Promise.resolve(betterncm.app.writeConfig(J,JSON.stringify(n))).catch(e=>{console.error("[Taskbar Lyrics] \u5199\u5165\u6587\u4EF6\u914D\u7F6E\u5931\u8D25:",e)})}async function Z(){let n=await yt();if(n){for(let t of Object.keys(k))n[t]!==void 0&&plugin.setConfig(t,n[t]);let e=n;if(e.karaoke_mode!==void 0){let t=e.karaoke_mode,r=e.karaoke_effect??0;t===0?u.karaoke_effect=g.NONE:r===3?u.karaoke_effect=t===2?g.OUTLINE_COVER:g.OUTLINE_CHARACTER:r===4?u.karaoke_effect=t===2?g.SCALE_SHADOW_COVER:g.SCALE_SHADOW_CHARACTER:u.karaoke_effect=g.GRADIENT_COVER}else typeof e.karaoke_enabled=="boolean"&&(u.karaoke_effect=e.karaoke_enabled?g.GRADIENT_COVER:g.NONE);u.karaoke_effect===1&&(u.karaoke_effect=g.GRADIENT_COVER)}Q=!0,q(),wt(),v()}function tt(n,e){try{betterncm_native.native_plugin.call("taskbar_lyrics.config",[n,String(e)])}catch(t){console.error("[Taskbar Lyrics] \u540C\u6B65\u914D\u7F6E\u5230 native \u5931\u8D25:",t)}}function bt(n,e){plugin.setConfig(n,e),q(),tt(n,e)}var u=new Proxy({...k},{get(n,e){let t=e;return t in k?z(t):n[e]},set(n,e,t){let r=e;return r in k?(bt(r,t),!0):(n[e]=t,!0)}});function wt(){for(let n of Object.keys(k))tt(n,z(n))}var L={primary:" ",secondary:" "},_={offset:-1,length:0,progress:0};function v(){try{let n=betterncm_native.native_plugin;n.call("taskbar_lyrics.update",[]),n.call("taskbar_lyrics.config",["lyric_primary",L.primary]),n.call("taskbar_lyrics.config",["lyric_secondary",L.secondary])}catch(n){console.error("[Taskbar Lyrics] \u901A\u77E5 native \u66F4\u65B0\u5E03\u5C40\u5931\u8D25:",n)}}function et(n,e,t){let r=n||" ",o=e||" ",s=t&&u.karaoke_effect!==g.NONE?t.offset:-1,i=t&&u.karaoke_effect!==g.NONE?t.length:0,a=t&&u.karaoke_effect!==g.NONE?Math.max(0,Math.min(1e3,Math.round((t.progress??0)*1e3))):0,c=L.primary!==r||L.secondary!==o,l=_.offset!==s||_.length!==i||_.progress!==a;if(!(!c&&!l)){L.primary=r,L.secondary=o,_.offset=s,_.length=i,_.progress=a;try{let d=betterncm_native.native_plugin;c&&(d.call("taskbar_lyrics.config",["lyric_primary",r]),d.call("taskbar_lyrics.config",["lyric_secondary",o])),l&&(d.call("taskbar_lyrics.config",["active_offset",String(s)]),d.call("taskbar_lyrics.config",["active_length",String(i)]),d.call("taskbar_lyrics.config",["active_progress",String(a)])),c?d.call("taskbar_lyrics.update",[]):d.call("taskbar_lyrics.redraw",[])}catch(d){console.error("[Taskbar Lyrics] \u53D1\u9001\u6B4C\u8BCD\u5230 native \u5931\u8D25:",d)}}}var xt=[["Microsoft YaHei UI","\u5FAE\u8F6F\u96C5\u9ED1 UI"],["Microsoft YaHei","\u5FAE\u8F6F\u96C5\u9ED1"],["DengXian","\u7B49\u7EBF"],["SimSun","\u5B8B\u4F53"],["NSimSun","\u65B0\u5B8B\u4F53"],["SimHei","\u9ED1\u4F53"],["KaiTi","\u6977\u4F53"],["FangSong","\u4EFF\u5B8B"]],nt="cached_installed_fonts_v3",G=null;function W(){return[...xt]}function K(){try{let n=plugin.getConfig(nt,"");if(n){let e=JSON.parse(n);if(Array.isArray(e)&&e.length)return e}}catch{}return null}function rt(){return G||(G=vt().catch(n=>(console.error("[Taskbar Lyrics] \u679A\u4E3E\u7CFB\u7EDF\u5B57\u4F53\u5931\u8D25:",n),K()??W()))),G}function kt(n){let e=n.trim();if(!e)return null;let t=e.indexOf("|");return t<=0||t===e.length-1?[e,e]:[e.slice(0,t),e.slice(t+1)]}async function vt(){let n=await betterncm.app.getDataPath();if(!n)throw new Error("\u65E0\u6CD5\u83B7\u53D6 BetterNCM \u6570\u636E\u76EE\u5F55");let e=`${n}\\taskbar_lyrics_fonts.ps1`,t=`${n}\\taskbar_lyrics_fonts.txt`,r=`Add-Type -AssemblyName PresentationCore
$result = New-Object 'System.Collections.Generic.List[string]'
foreach ($fam in [System.Windows.Media.Fonts]::SystemFontFamilies) {
  try {
    $tf = New-Object System.Windows.Media.Typeface($fam)
    $gt = $null
    if ($tf.TryGetGlyphTypeface([ref]$gt)) {
      if ($gt.CharacterToGlyphMap.ContainsKey(0x4E2D)) {
        $name = $fam.Source
        foreach ($entry in $gt.FamilyNames) {
          if ($entry.Key.IetfLanguageTag -like 'zh*') { $name = $entry.Value; break }
        }
        $result.Add(($fam.Source -replace '\\|', '') + '|' + ($name -replace '\\|', ''))
      }
    }
  } catch {}
}
$result | Out-File -Encoding utf8 -FilePath "${t}"
`;await betterncm.fs.writeFileText(e,r);try{await betterncm.fs.remove(t)}catch{}if(!await betterncm.app.exec(`powershell -NoProfile -ExecutionPolicy Bypass -File "${e}"`))throw new Error("\u65E0\u6CD5\u542F\u52A8 PowerShell \u679A\u4E3E\u5B57\u4F53");for(let c=0;c<25&&(await betterncm.utils.delay(300),!await betterncm.fs.exists(t));c++);if(!await betterncm.fs.exists(t))throw new Error("\u5B57\u4F53\u679A\u4E3E\u8D85\u65F6");let s=(await betterncm.fs.readFileText(t)).replace(/^\uFEFF/,""),i=[],a=new Set;for(let c of s.split(/\r?\n/)){let l=kt(c);l&&!a.has(l[0])&&(a.add(l[0]),i.push(l))}if(i.sort((c,l)=>c[1].localeCompare(l[1],"zh-Hans-CN")),!i.length)throw new Error("\u5B57\u4F53\u5217\u8868\u4E3A\u7A7A");return plugin.setConfig(nt,JSON.stringify(i)),i}var it="0.2.6";var Tt=`
.tw-settings {
    --tl-text: #1f2328;
    --tl-sub-text: #6b7280;
    --tl-accent: #1677ff;
    --tl-accent-soft: rgba(22, 119, 255, 0.12);
    --tl-row-bg: #ffffff;
    --tl-row-hover: #f6f8fa;
    --tl-control-bg: #ffffff;
    --tl-control-border: #d5d9e0;
    --tl-control-border-hover: #aeb6c2;
    --tl-divider: #e7e9ee;
    --tl-switch-off: #c4c9d0;
    --tl-card-shadow: 0 1px 2px rgba(16, 24, 40, 0.05);
    --tl-danger: #d4380d;
    --tl-danger-soft: rgba(212, 56, 13, 0.08);
    --tl-arrow: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%236b7280' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpolyline points='6 9 12 15 18 9'/%3E%3C/svg%3E");
    font-family: 'Microsoft YaHei UI', 'Segoe UI', sans-serif;
    font-size: 13px;
    color: var(--tl-text);
    max-width: 980px;
    margin: 0 auto;
    padding: 6px 4px 28px;
    color-scheme: light;
}

.tw-settings.tw-dark {
    --tl-text: #e8e9ec;
    --tl-sub-text: #8b909a;
    --tl-accent: #4f9cff;
    --tl-accent-soft: rgba(79, 156, 255, 0.15);
    --tl-row-bg: #26262c;
    --tl-row-hover: #2d2d34;
    --tl-control-bg: #1d1d22;
    --tl-control-border: #3d3d46;
    --tl-control-border-hover: #55555f;
    --tl-divider: #35353d;
    --tl-switch-off: #4a4a54;
    --tl-card-shadow: none;
    --tl-danger: #ff7875;
    --tl-danger-soft: rgba(255, 120, 117, 0.12);
    --tl-arrow: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%238b909a' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpolyline points='6 9 12 15 18 9'/%3E%3C/svg%3E");
    color-scheme: dark;
}

.tw-settings * {
    box-sizing: border-box;
}

.tw-settings .tw-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
    margin-bottom: 4px;
}
.tw-settings .tw-title {
    font-size: 21px;
    font-weight: 700;
    line-height: 1.25;
    color: var(--tl-text);
}
.tw-settings .tw-subtitle {
    margin-top: 4px;
    font-size: 12px;
    color: var(--tl-sub-text);
}
.tw-settings .tw-version {
    flex: 0 0 auto;
    padding: 4px 10px;
    border-radius: 999px;
    background: var(--tl-accent-soft);
    color: var(--tl-accent);
    font-size: 12px;
    font-weight: 600;
    white-space: nowrap;
}

.tw-settings .tw-section {
    margin-top: 20px;
}
.tw-settings .tw-section-title {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 0 0 8px 2px;
    font-size: 13px;
    font-weight: 600;
    color: var(--tl-text);
    letter-spacing: 0.02em;
}
.tw-settings .tw-section-title::before {
    content: "";
    width: 3px;
    height: 14px;
    border-radius: 2px;
    background: var(--tl-accent);
}

.tw-settings .tw-card {
    display: grid;
    grid-template-columns: 1fr;
    gap: 1px;
    background: var(--tl-divider);
    border: 1px solid var(--tl-divider);
    border-radius: 12px;
    overflow: hidden;
    box-shadow: var(--tl-card-shadow);
}
.tw-settings .tw-card.tw-grid {
    grid-template-columns: repeat(auto-fit, minmax(340px, 1fr));
}
.tw-settings .tw-cell {
    display: flex;
    align-items: center;
    min-height: 46px;
    padding: 8px 14px;
    background: var(--tl-row-bg);
    transition: background-color 0.15s;
}
.tw-settings .tw-cell:hover {
    background: var(--tl-row-hover);
}
.tw-settings .tw-icon {
    flex: 0 0 18px;
    width: 18px;
    height: 18px;
    margin-right: 10px;
    color: var(--tl-sub-text);
}
.tw-settings .tw-label {
    flex: 1;
    min-width: 0;
}
.tw-settings .tw-label-title {
    font-size: 14px;
    font-weight: 500;
    line-height: 1.35;
    color: var(--tl-text);
}
.tw-settings .tw-label-sub {
    margin-top: 2px;
    font-size: 12px;
    line-height: 1.35;
    color: var(--tl-sub-text);
}
.tw-settings .tw-control {
    flex: 0 0 auto;
    margin-left: 14px;
    display: flex;
    align-items: center;
}

.tw-settings .tw-columns {
    display: flex;
    flex-wrap: wrap;
    gap: 0 16px;
    align-items: flex-start;
}
.tw-settings .tw-column {
    flex: 1 1 360px;
    min-width: 0;
}

.tw-settings select,
.tw-settings input[type="number"],
.tw-settings input[type="text"] {
    height: 30px;
    padding: 0 10px;
    border: 1px solid var(--tl-control-border);
    border-radius: 8px;
    background-color: var(--tl-control-bg);
    color: var(--tl-text);
    font-family: inherit;
    font-size: 13px;
    outline: none;
    transition: border-color 0.15s, box-shadow 0.15s;
}
.tw-settings select:hover,
.tw-settings input[type="number"]:hover {
    border-color: var(--tl-control-border-hover);
}
.tw-settings select:focus,
.tw-settings input[type="number"]:focus {
    border-color: var(--tl-accent);
    box-shadow: 0 0 0 3px var(--tl-accent-soft);
}
.tw-settings select {
    appearance: none;
    -webkit-appearance: none;
    padding-right: 28px;
    background-image: var(--tl-arrow);
    background-repeat: no-repeat;
    background-position: right 9px center;
    background-size: 12px;
    cursor: pointer;
    max-width: 100%;
}
.tw-settings select option {
    background-color: var(--tl-control-bg);
    color: var(--tl-text);
}
.tw-settings input[type="number"] {
    width: 78px;
}
.tw-settings input[type="number"].tw-alpha-input {
    width: 62px;
}

.tw-settings .tw-slider {
    display: flex;
    align-items: center;
    gap: 10px;
}
.tw-settings .tw-slider input[type="range"] {
    width: 150px;
    margin: 0;
    accent-color: var(--tl-accent);
    cursor: pointer;
}
.tw-settings .tw-slider-value {
    min-width: 34px;
    padding: 3px 8px;
    border: 1px solid var(--tl-divider);
    border-radius: 6px;
    background: var(--tl-control-bg);
    color: var(--tl-text);
    font-size: 12px;
    text-align: center;
    font-variant-numeric: tabular-nums;
}

.tw-settings .tw-switch {
    position: relative;
    display: inline-block;
    width: 40px;
    height: 22px;
    cursor: pointer;
}
.tw-settings .tw-switch input {
    opacity: 0;
    width: 0;
    height: 0;
    position: absolute;
}
.tw-settings .tw-switch-track {
    position: absolute;
    inset: 0;
    border-radius: 999px;
    background: var(--tl-switch-off);
    transition: background-color 0.2s;
}
.tw-settings .tw-switch-dot {
    position: absolute;
    top: 3px;
    left: 3px;
    width: 16px;
    height: 16px;
    border-radius: 50%;
    background: #fff;
    box-shadow: 0 1px 2px rgba(0, 0, 0, 0.35);
    transition: transform 0.2s;
}
.tw-settings .tw-switch input:checked + .tw-switch-track {
    background: var(--tl-accent);
}
.tw-settings .tw-switch input:checked + .tw-switch-track .tw-switch-dot {
    transform: translateX(18px);
}

.tw-settings .tw-color {
    display: flex;
    align-items: center;
    gap: 8px;
}
.tw-settings .tw-color input[type="color"] {
    width: 34px;
    height: 28px;
    padding: 0;
    border: 1px solid var(--tl-control-border);
    border-radius: 8px;
    background: none;
    cursor: pointer;
    overflow: hidden;
}
.tw-settings .tw-color input[type="color"]::-webkit-color-swatch-wrapper {
    padding: 0;
}
.tw-settings .tw-color input[type="color"]::-webkit-color-swatch {
    border: none;
    border-radius: 7px;
}
.tw-settings .tw-alpha-label {
    margin-left: 4px;
    font-size: 12px;
    color: var(--tl-sub-text);
}

.tw-settings .tw-link {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 30px;
    padding: 0 12px;
    border: 1px solid var(--tl-control-border);
    border-radius: 8px;
    background: var(--tl-control-bg);
    color: var(--tl-accent);
    font-size: 12.5px;
    text-decoration: none;
    cursor: pointer;
    white-space: nowrap;
    transition: border-color 0.15s, background-color 0.15s;
}
.tw-settings .tw-link:hover {
    border-color: var(--tl-accent);
    background: var(--tl-accent-soft);
}

.tw-settings .tw-footer {
    display: flex;
    justify-content: flex-end;
    margin-top: 18px;
}
.tw-settings .tw-reset {
    height: 32px;
    padding: 0 16px;
    border: 1px solid var(--tl-control-border);
    border-radius: 8px;
    background: var(--tl-control-bg);
    color: var(--tl-text);
    font-family: inherit;
    font-size: 13px;
    cursor: pointer;
    transition: border-color 0.15s, color 0.15s, background-color 0.15s;
}
.tw-settings .tw-reset:hover {
    border-color: var(--tl-danger);
    color: var(--tl-danger);
    background: var(--tl-danger-soft);
}
`;async function Et(n){let e=!0;try{let t=await betterncm.app.isLightTheme();e=t===!0||t===1||t==="true"||t==="1"}catch(t){console.warn("[TaskBarLyrics] \u68C0\u6D4B\u7CFB\u7EDF\u4E3B\u9898\u5931\u8D25\uFF0C\u4F7F\u7528\u4EAE\u8272:",t)}n.classList.toggle("tw-dark",!e)}function _t(n){let e="http://www.w3.org/2000/svg",t=document.createElementNS(e,"svg");t.setAttribute("viewBox","0 0 24 24"),t.setAttribute("class","tw-icon");let r={font:'<text x="3" y="17" font-size="14" font-weight="600" fill="currentColor" font-family="sans-serif">Aa</text>',"margin-left":'<rect x="3" y="4" width="18" height="16" rx="2" fill="none" stroke="currentColor" stroke-width="1.5"/><rect x="5" y="6" width="7" height="12" rx="1" fill="currentColor" opacity="0.45"/>',"margin-right":'<rect x="3" y="4" width="18" height="16" rx="2" fill="none" stroke="currentColor" stroke-width="1.5"/><rect x="12" y="6" width="7" height="12" rx="1" fill="currentColor" opacity="0.45"/>',"align-window":'<rect x="3" y="4" width="18" height="16" rx="2" fill="none" stroke="currentColor" stroke-width="1.5"/><rect x="9" y="6" width="6" height="12" rx="1" fill="currentColor" opacity="0.45"/>',color:'<path d="M12 3 C12 3 6 10 6 14 a6 6 0 0 0 12 0 C18 10 12 3 12 3 Z" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M9 14 a3 3 0 0 0 3 3" fill="none" stroke="currentColor" stroke-width="1.5"/>',size:'<text x="2" y="18" font-size="16" font-weight="700" fill="currentColor" font-family="sans-serif">A</text><text x="15" y="18" font-size="10" fill="currentColor" font-family="sans-serif">a</text>',weight:'<text x="6" y="18" font-size="15" font-weight="800" fill="currentColor" font-family="sans-serif">B</text>',slope:'<text x="8" y="18" font-size="15" font-style="italic" fill="currentColor" font-family="sans-serif">I</text>',underline:'<text x="7" y="13" font-size="12" fill="currentColor" font-family="sans-serif">U</text><rect x="6" y="16" width="12" height="2" rx="1" fill="currentColor"/>',strike:'<text x="7" y="17" font-size="12" fill="currentColor" font-family="sans-serif">S</text><rect x="5" y="10" width="14" height="2" rx="1" fill="currentColor"/>',align:'<rect x="4" y="5" width="16" height="2" rx="1" fill="currentColor"/><rect x="4" y="10" width="10" height="2" rx="1" fill="currentColor"/><rect x="4" y="15" width="14" height="2" rx="1" fill="currentColor"/>',link:'<path d="M9 15l6-6M11 7l1.5-1.5a3.5 3.5 0 0 1 5 5L15 13M13 17l-1.5 1.5a3.5 3.5 0 0 1-5-5L9 11" fill="none" stroke="currentColor" stroke-width="1.5"/>',info:'<circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M12 11v5M12 8h.01" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>'};return t.innerHTML=r[n]??'<circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" stroke-width="1.5"/>',t}var Lt={[g.NONE]:"\u65E0",[g.GRADIENT_COVER]:"\u6E10\u53D8\u8986\u76D6",[g.OUTLINE_CHARACTER]:"\u63CF\u8FB9\u9AD8\u4EAE\uFF08\u9010\u5B57\u5F0F\uFF09",[g.OUTLINE_COVER]:"\u63CF\u8FB9\u9AD8\u4EAE\uFF08\u8986\u76D6\u5F0F\uFF09",[g.SCALE_SHADOW_CHARACTER]:"\u653E\u5927\u9634\u5F71\uFF08\u9010\u5B57\u5F0F\uFF09",[g.SCALE_SHADOW_COVER]:"\u653E\u5927\u9634\u5F71\uFF08\u8986\u76D6\u5F0F\uFF09"},Nt={[S.AUTO]:"\u81EA\u52A8",[S.LEFT]:"\u5DE6\u5BF9\u9F50",[S.CENTER]:"\u5C45\u4E2D",[S.RIGHT]:"\u53F3\u5BF9\u9F50"},St={[x.THIN]:"\u6781\u7EC6",[x.EXTRA_LIGHT]:"\u7279\u7EC6",[x.LIGHT]:"\u7EC6\u4F53",[x.NORMAL]:"\u6B63\u5E38",[x.MEDIUM]:"\u4E2D\u7B49",[x.SEMI_BOLD]:"\u534A\u7C97",[x.BOLD]:"\u7C97\u4F53",[x.EXTRA_BOLD]:"\u7279\u7C97",[x.BLACK]:"\u8D85\u7C97"},It={[N.NORMAL]:"\u6B63\u5E38",[N.ITALIC]:"\u659C\u4F53\uFF08\u5B57\u4F53\u5305\u542B\u7684\u8BBE\u8BA1\uFF09",[N.OBLIQUE]:"\u503E\u659C\uFF08\u5F3A\u5236\u5C06\u5B57\u7B26\u503E\u659C\uFF09"},At={[E.LEADING]:"\u5DE6\u5BF9\u9F50",[E.CENTER]:"\u5C45\u4E2D",[E.TRAILING]:"\u53F3\u5BF9\u9F50",[E.JUSTIFIED]:"\u4E24\u7AEF\u5BF9\u9F50"};function y(n,e,t,r){let o=document.createElement("div");o.className="tw-cell",o.appendChild(_t(n));let s=document.createElement("div");s.className="tw-label";let i=document.createElement("div");if(i.className="tw-label-title",i.textContent=e,s.appendChild(i),t){let c=document.createElement("div");c.className="tw-label-sub",c.textContent=t,s.appendChild(c)}o.appendChild(s);let a=document.createElement("div");return a.className="tw-control",a.appendChild(r),o.appendChild(a),o}function I(n,e,t,r="120px"){let o=document.createElement("select");o.style.width=r;let s=Array.isArray(n)?n.map(i=>Array.isArray(i)?i:[i,i]):Object.entries(n).map(([i,a])=>[i,a]);for(let[i,a]of s){let c=document.createElement("option");c.value=i,c.textContent=a,c.selected=i==String(e),o.appendChild(c)}return o.addEventListener("change",()=>t(o.value)),o}function Pt(n,e){let t=u.font_family,r=e.some(o=>o[0]===t)?e:[[t,t],...e];n.replaceChildren();for(let[o,s]of r){let i=document.createElement("option");i.value=o,i.textContent=s,i.selected=o===t,n.appendChild(i)}}function Ot(n,e,t,r,o){let s=document.createElement("div");s.className="tw-slider";let i=document.createElement("input");i.type="range",i.min=String(e),i.max=String(t),i.step=String(r),i.value=String(n);let a=document.createElement("span");return a.className="tw-slider-value",a.textContent=String(n),i.addEventListener("input",()=>{let c=parseInt(i.value,10);a.textContent=String(c),o(c)}),s.appendChild(i),s.appendChild(a),s}function ot(n){let e=document.createElement("a");return e.className="tw-link",e.textContent="\u6253\u5F00 \u2197",e.addEventListener("click",()=>{try{betterncm.ncm.openUrl(n)}catch(t){console.error("[Taskbar Lyrics] \u6253\u5F00\u94FE\u63A5\u5931\u8D25:",t)}}),e}function U(n,e){let t=document.createElement("input");return t.type="number",t.className="tw-number",t.value=String(n),t.addEventListener("change",()=>{let r=parseInt(t.value,10);Number.isFinite(r)&&e(r)}),t}function st(n,e){let t=document.createElement("label");t.className="tw-switch";let r=document.createElement("input");r.type="checkbox",r.checked=n;let o=document.createElement("span");o.className="tw-switch-track";let s=document.createElement("span");return s.className="tw-switch-dot",o.appendChild(s),r.addEventListener("change",()=>e(r.checked)),t.appendChild(r),t.appendChild(o),t}function Mt(n,e){let t=document.createElement("div");t.className="tw-color";let r=n>>24&255,o=n>>16&255,s=n>>8&255,i=n&255,a=document.createElement("input");a.type="color",a.value=`#${o.toString(16).padStart(2,"0")}${s.toString(16).padStart(2,"0")}${i.toString(16).padStart(2,"0")}`;let c=document.createElement("span");c.className="tw-alpha-label",c.textContent="\u900F\u660E\u5EA6";let l=document.createElement("input");l.type="number",l.className="tw-alpha-input",l.min="0",l.max="255",l.value=String(r);let d=()=>{let f=a.value.substring(1),h=parseInt(f,16),b=parseInt(l.value,10),w=Number.isFinite(b)?b&255:255;e(w<<24|h)};return a.addEventListener("change",d),l.addEventListener("change",d),t.appendChild(a),t.appendChild(c),t.appendChild(l),t}function Ft(){let n=document.createElement("div");n.className="tw-header";let e=document.createElement("div"),t=document.createElement("div");t.className="tw-title",t.textContent="TaskBarLyrics \u8BBE\u7F6E";let r=document.createElement("div");r.className="tw-subtitle",r.textContent="BetterNCM \u6269\u5C55 \xB7 Windows 11 \xB7 \u9010\u5B57\u6B4C\u8BCD",e.appendChild(t),e.appendChild(r),n.appendChild(e);let o=document.createElement("span");return o.className="tw-version",o.textContent=`v${it}`,n.appendChild(o),n}function M(n,e,t=!1){let r=document.createElement("section");r.className="tw-section";let o=document.createElement("div");o.className="tw-section-title",o.textContent=n,r.appendChild(o);let s=document.createElement("div");s.className=t?"tw-card tw-grid":"tw-card";for(let i of e)s.appendChild(i);return r.appendChild(s),r}function at(n){let e=n==="primary"?"color_primary":"color_secondary",t=n==="primary"?"size_primary":"size_secondary",r=n==="primary"?"weight_primary":"weight_secondary",o=n==="primary"?"slope_primary":"slope_secondary",s=n==="primary"?"underline_primary":"underline_secondary",i=n==="primary"?"strikethrough_primary":"strikethrough_secondary",a=n==="primary"?"align_primary":"align_secondary",c=(l,d)=>{u[l]=d,v()};return[y("color","\u989C\u8272","",Mt(u[e],l=>c(e,l))),y("size","\u5B57\u4F53\u5927\u5C0F","",U(u[t],l=>c(t,l))),y("weight","\u5B57\u4F53\u7C97\u7EC6","",I(St,u[r],l=>c(r,parseInt(l,10)),"100px")),y("slope","\u5B57\u4F53\u6837\u5F0F","",I(It,u[o],l=>c(o,parseInt(l,10)),"150px")),y("underline","\u4E0B\u5212\u7EBF","",st(u[s],l=>c(s,l))),y("strike","\u5220\u9664\u7EBF","",st(u[i],l=>c(i,l))),y("align","\u6587\u672C\u5BF9\u9F50","",I(At,u[a],l=>c(a,parseInt(l,10)),"110px"))]}function lt(n){let e=document.createElement("style");e.textContent=Tt,n.appendChild(e),n.appendChild(Ft());let t=I(K()??W(),u.font_family,d=>{u.font_family=d,v()},"210px");rt().then(d=>Pt(t,d));let r=[y("font","\u5B57\u4F53","",t),y("weight","\u6B4C\u8BCD\u9AD8\u4EAE\u6548\u679C","",I(Lt,u.karaoke_effect,d=>{u.karaoke_effect=parseInt(d,10),v()},"164px")),y("align-window","\u7A97\u53E3\u5BF9\u9F50\u65B9\u5F0F","",I(Nt,u.window_alignment,d=>{u.window_alignment=parseInt(d,10),v()},"110px")),y("size","\u884C\u95F4\u8DDD","",Ot(u.line_spacing,-10,20,1,d=>{u.line_spacing=d,v()})),y("margin-left","\u5DE6\u8FB9\u8DDD","",U(u.margin_left,d=>{u.margin_left=d,v()})),y("margin-right","\u53F3\u8FB9\u8DDD","",U(u.margin_right,d=>{u.margin_right=d,v()}))];n.appendChild(M("\u901A\u7528\u8BBE\u7F6E",r,!0));let o=document.createElement("div");o.className="tw-columns";let s=document.createElement("div");s.className="tw-column",s.appendChild(M("\u4E3B\u8981\u6B4C\u8BCD\u8BBE\u7F6E",at("primary")));let i=document.createElement("div");i.className="tw-column",i.appendChild(M("\u6B21\u8981\u6B4C\u8BCD\u8BBE\u7F6E",at("secondary"))),o.appendChild(s),o.appendChild(i),n.appendChild(o);let a="https://github.com/GZHback/TaskbarLyrics-BetterNCM";n.appendChild(M("\u5173\u4E8E",[y("link","\u6E90\u7801\u4ED3\u5E93","\u5728 GitHub \u4E0A\u67E5\u770B\u9879\u76EE\u6E90\u4EE3\u7801",ot(a)),y("link","\u95EE\u9898\u53CD\u9988","\u9047\u5230\u95EE\u9898\u6216\u5EFA\u8BAE\uFF0C\u6B22\u8FCE\u63D0\u4EA4 Issue",ot(`${a}/issues`))]));let c=document.createElement("div");c.className="tw-footer";let l=document.createElement("button");l.type="button",l.className="tw-reset",l.textContent="\u91CD\u7F6E\u4E3A\u9ED8\u8BA4\u8BBE\u7F6E",l.addEventListener("click",()=>{for(let d of Object.keys(k))u[d]=k[d];v(),n.replaceChildren(),lt(n)}),c.appendChild(l),n.appendChild(c)}function ct(){let n=document.createElement("div");return n.className="tw-settings",Et(n),lt(n),n}var B=null;function Rt(){try{u.font_family||(u.font_family="Microsoft YaHei UI"),B||(B=new O((n,e,t,r)=>{try{let o=n[e],s=o?.text??"",i=t?o?.translation??"":n[e+1]?.text??"";et(s,i,r)}catch(o){console.error("[Taskbar Lyrics] \u66F4\u65B0\u6B4C\u8BCD\u51FA\u9519:",o)}})),B.start(),Z().catch(n=>{console.error("[Taskbar Lyrics] \u6062\u590D\u914D\u7F6E\u5931\u8D25:",n)})}catch(n){console.error("[Taskbar Lyrics] \u63D2\u4EF6\u521D\u59CB\u5316\u5931\u8D25:",n)}}plugin.onLoad(Rt);plugin.onConfig(()=>ct());})();
