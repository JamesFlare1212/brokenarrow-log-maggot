import type { BrowserWindow } from 'electron';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export async function verifyMatchTimeline(window: BrowserWindow) {
  const original = window.getSize();
  try {
    window.setSize(1640, 1040);
    const checks = (await window.webContents.executeJavaScript(`(async()=>{
      const wait = async(label,find) => {
        const deadline=Date.now()+10000;
        while(Date.now()<deadline){
          const node=find();
          if(node)return node;
          await new Promise(r=>setTimeout(r,30));
        }
        throw new Error('Replay smoke timed out at '+label);
      };
      const click=(element)=>{element.focus();element.click();};
      const text=(root,pattern)=>Array.from(root.querySelectorAll('button')).find(node=>pattern.test(node.textContent.trim()));
      const response=await window.assistant.invoke('matches.timeline',{fid:'10205642',force:false});
      if(response.status!=='ready')throw new Error('Missing official replay');
      history.pushState(null,'','#archive/match/10205642');
      window.dispatchEvent(new HashChangeEvent('hashchange'));
      const tab=await wait('tab',()=>Array.from(document.querySelectorAll('[data-testid="match-detail-views"] [role="tab"]')).find(el=>/^(时间线|Timeline)$/.test(el.textContent.trim())));
      click(tab);
      const root=await wait('official replay',()=>document.querySelector('[data-testid="replay-analysis"]'));
      const get=name=>root.querySelector('[data-testid="'+name+'"]');
      const select=async(view,content)=>{
        click(get('view-'+view));
        return wait(view,()=>get(content));
      };
      const plot=await wait('value chart',()=>get('force-chart'));
      const range=get('timeline-deaths-range').textContent;
      const losses=range.includes('21:33') && range.includes('23:03') && root.querySelectorAll('[data-testid="timeline-death-row"]').length===12;
      const event=Array.from(root.querySelectorAll('[data-testid="moment"]')).find(el=>el.textContent.includes('LWOLFACE') && el.textContent.includes('1,095'));
      click(event);
      await wait('streak',()=>get('selected-moment')?.textContent.includes('1,095'));
      const exactEventSeek=plot.getAttribute('aria-valuenow')==='545';
      click(text(root,/^(分钟数据|Minute data)$/));
      const dialog=await wait('minute dialog',()=>document.querySelector('[role="dialog"]'));
      click(text(dialog,/^03:00$/));
      await wait('seek and focus',()=>plot.getAttribute('aria-valuenow')==='180' && document.activeElement===plot);
      const nestedFocus=document.activeElement===plot;
      const bottom=get('timeline-death-row');
      bottom.scrollIntoView({block:'start'});
      await new Promise(r=>requestAnimationFrame(r));
      const page=document.querySelector('.match-detail-page');
      const nestedScroll=page.scrollTop>0&&scrollY===0;
      const life=await select('life','life-row');
      click(life);
      await wait('unit report',()=>document.querySelector('[role="dialog"] [data-testid="kill-detail"]'));
      const unitDialog=document.querySelector('[role="dialog"]');
      const linkedKills=unitDialog.querySelectorAll('[data-testid="kill-detail"]').length===5;
      click(unitDialog.querySelector('button[aria-label="关闭"],button[aria-label="Close"]'));
      await wait('unit close',()=>!document.querySelector('[role="dialog"]'));
      await select('scatter','pareto-line');
      const scatterCoverage=Array.from(root.querySelectorAll('[data-testid="trade-point"]')).reduce((n,node)=>n+Number(node.dataset.count),0);
      const report=await select('settlement','unit-record');
      const reportValue=report.textContent.includes('1,950');
      const map=await select('map','loss-map');
      await wait('area total',()=>get('map-selection')?.dataset.value==='6300');
      const minimap=await wait('packaged local game map',()=>map.querySelector('[data-testid="map-terrain"]')?.naturalWidth===1200);
      const mapReady=!!map.querySelector('canvas')&&get('map-radius')?.getAttribute('r')==='32'&&root.querySelectorAll('[data-testid="map-loss"]').length===48;
      await select('overview','force-chart');
      const back=document.querySelector('.topbar a[href="#archive"]');
      const b=back.getBoundingClientRect();
      return {
        bridgeTimeline:response.data.duration===2507 && response.data.sorties.length===770 && response.data.replayDeaths.length===405,
        archiveEntry:location.hash==='#archive/match/10205642',
        rangeLosses:losses,
        exactEventSeek,
        minuteSeek:plot.getAttribute('aria-valuenow')==='180',
        nestedFocus,nestedScroll,
        toolbarClear:back.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2)),
        linkedKills,scatterCoverage:scatterCoverage===483 && scatterCoverage===response.data.sorties.filter(u=>u.kills>0||u.death!==null).length,reportValue,mapReady,minimap,
      };
    })()`)) as Record<string, boolean>;
    const minimum = window.getMinimumSize();
    window.setSize(minimum[0]!, minimum[1]!);
    Object.assign(
      checks,
      await window.webContents.executeJavaScript(`(async()=>{
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      const root=document.querySelector('[data-testid="replay-analysis"]');
      root.scrollIntoView({block:'start'});
      await new Promise(r=>requestAnimationFrame(r));
      const page=document.querySelector('.match-detail-page');
      const topbar=document.querySelector('.topbar').getBoundingClientRect();
      const tabs=root.querySelectorAll('[data-testid="timeline-views"] [role="tab"]');
      return {
        containerResponsive:tabs.length===5 && !!root.querySelector('[data-testid="force-chart"]'),
        minimumWidthContained:root.scrollWidth<=root.clientWidth+1 && page.scrollWidth<=page.clientWidth+1,
        stickyToolbarSeparation:root.getBoundingClientRect().top>=topbar.bottom-1,
        localizedExit:Array.from(tabs).some(tab=>/^(战局走势|Overview)$/.test(tab.getAttribute('aria-label')||'')),
      };
    })()`),
    );
    if (process.env.BA_SMOKE_CAPTURE_DIR) {
      await mkdir(process.env.BA_SMOKE_CAPTURE_DIR, { recursive: true });
      await writeFile(
        join(process.env.BA_SMOKE_CAPTURE_DIR, 'timeline-integrated.png'),
        (await window.capturePage()).toPNG(),
      );
    }
    window.setSize(1640, 1040);
    Object.assign(
      checks,
      await window.webContents.executeJavaScript(`(async()=>{
      const wait=async(label,find)=>{
        const deadline=Date.now()+12000;
        while(Date.now()<deadline){
          const value=find();
          if(value)return value;
          await new Promise(resolve=>setTimeout(resolve,40));
        }
        throw new Error('Archive replay verification timed out at '+label);
      };
      const open=async fid=>{
        history.replaceState(null,'','#archive'); window.dispatchEvent(new HashChangeEvent('hashchange'));
        const grid=await wait('archive grid',()=>!document.querySelector('.match-detail-page')&&document.querySelector('.archive-panel button[aria-label="网格视图"], .archive-panel button[aria-label="Grid view"]'));
        if(grid.getAttribute('aria-pressed')!=='true'){
          const filter=document.querySelector('.archive-panel [role="switch"]');
          if(filter?.getAttribute('aria-checked')==='false')filter.click();
          const sort=await wait('time column',()=>document.querySelector('.archive-table thead th:nth-child(6)'));
          for(let n=0;n<3&&sort.getAttribute('aria-sort')!=='descending';n++){
            sort.querySelector('button').click();
            await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
          }
          grid.click();
        }
        const card=await wait('archive card '+fid,()=>!document.querySelector('.match-detail-page')&&document.querySelector('.archive-card-map[data-match-open="'+fid+'"]'));
        card.click();
        const tab=await wait('timeline tab '+fid,()=>Array.from(document.querySelectorAll('[data-testid="match-detail-views"] [role="tab"]')).find(n=>/^(时间线|Timeline)$/.test(n.textContent.trim())));
        tab.click();
        const button=await wait('map tab '+fid,()=>document.querySelector('[data-testid="view-map"]'));
        button.click();
        return wait('minimap '+fid,()=>{const img=document.querySelector('[data-testid="map-terrain"]');return img?.naturalWidth===1200&&img});
      };
      const saved=await open('10006426');
      const savedMap=saved.dataset.scene==='baltiisk'&&!!document.querySelector('[data-testid="loss-map"]')&&document.querySelector('[data-testid="map-selection"]')?.dataset.value==='12240';
      document.querySelector('[data-testid="view-settlement"]').click();
      const renderedIcon=await wait('unit silhouette',()=>document.querySelector('[data-testid="unit-record"] svg[data-icon] path'));
      const unitsVector=renderedIcon.getAttribute('d').length>40;
      const oil=await open('10006836');
      const latestLosses=oil.dataset.scene==='oil-refinery'&&(document.querySelector('[data-testid="time-total"]')?.textContent==='48,565'||!!document.querySelector('[data-testid="loss-map"]'));
      return {savedMap,unitsVector,latestLosses};
    })()`),
    );
    await window.webContents.executeJavaScript(
      `history.replaceState(null,'','#archive'); window.dispatchEvent(new HashChangeEvent('hashchange'));`,
    );
    return checks;
  } finally {
    window.setSize(original[0]!, original[1]!);
  }
}
