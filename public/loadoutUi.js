(function (global) {
  'use strict';
  const armor = typeof module !== 'undefined' && module.exports ? require('./armor.js') : global.ARMOR;
  const SLOT_LABELS = {primary:'Primary',sidearm:'Sidearm',...armor.SLOT_NAMES};
  const ALL_SLOTS = ['primary','sidearm',...armor.SLOTS];
  const PRIMARY_ORDER = ['autoRifle','miniGun','sniper','shotgun'];
  const HOVER_HANDOFF_MS = 200;
  const HOVER_SETTLE_MS = 75;
  const number = value => new Intl.NumberFormat().format(value);

  function pointerPosition(event) {
    return event?.pointerType !== 'touch' && Number.isFinite(event?.clientX) && Number.isFinite(event.clientY)
      ? [event.clientX,event.clientY] : null;
  }

  function handoffTriangle(origin, rect) {
    const [x,y] = origin;
    // Use the near edge. A stacked panel can be reached vertically too.
    const edge = x < rect.left ? [0,rect.left,rect.top,rect.bottom] :
      x > rect.right ? [0,rect.right,rect.top,rect.bottom] :
      y < rect.top ? [1,rect.top,rect.left,rect.right] :
      y > rect.bottom ? [1,rect.bottom,rect.left,rect.right] : null;
    if(!edge)return null;
    const [axis,value,min,max]=edge;
    return {origin,axis,span:value-origin[axis],min:min-12,max:max+12,progress:0};
  }

  // One inventory entry represents the actual weapon + finish, or an owned
  // armor roll. Each locked armor entry purchases only that slot's piece.
  function loadoutItems(user, slot, weapons, skins) {
    if (slot === 'primary' || slot === 'sidearm') {
      const keys = slot === 'sidearm' ? ['pistol'] : PRIMARY_ORDER.filter(key => weapons[key]?.selectable !== false);
      return keys.flatMap(weaponKey => (skins[weaponKey] || []).map(skin => ({
        id:skin.key,key:skin.key,kind:'weapon',slot,weaponKey,
        name:skin.name === 'Default' ? weapons[weaponKey].name : skin.name,
        type:skin.rarity === 'exotic' ? `Exotic · ${weapons[weaponKey].name}` : weapons[weaponKey].name,
        rarity:skin.rarity,strikeDrop:skin.strikeDrop,description:skin.isDefault ? weapons[weaponKey].description : skin.description,
        owned:!!skin.isDefault || !!user?.skins?.owned?.includes(skin.key),price:skin.price || 0,
      })));
    }
    if (!armor.SLOTS.includes(slot)) return [];
    const items = [{id:`none:${slot}`,key:`none:${slot}`,kind:'none',slot,owned:true,name:'Unequipped',type:SLOT_LABELS[slot],description:'Use your original character appearance in this slot.'}];
    for (const definition of Object.values(armor.CATALOG).filter(item => item.slot === slot)) {
      const owned = (user?.armor?.items || []).filter(item => item.key === definition.key);
      for (const item of owned.length ? owned : [null]) items.push({
        id:item?.id || definition.key,key:definition.key,kind:'armor',slot,
        name:definition.name,type:definition.rarity === 'exotic' ? `Exotic ${SLOT_LABELS[slot].toLowerCase()}` : `${armor.SETS[definition.set].name} · ${armor.SETS[definition.set].role}`,
        description:definition.description,rarity:definition.rarity,owned:!!item,
        stats:item?.stats,ranges:definition.ranges,ability:definition.ability,
        price:definition.price,
      });
    }
    return items;
  }

  function equippedItem(user, slot, primary, weapons, skins) {
    const items = loadoutItems(user,slot,weapons,skins);
    if (armor.SLOTS.includes(slot)) return items.find(item => item.id === user?.armor?.equipped?.[slot]) || items[0];
    const weaponKey = slot === 'sidearm' ? 'pistol' : primary;
    const skinKey = user?.skins?.equippedByWeapon?.[weaponKey] || skins[weaponKey]?.find(item => item.isDefault)?.key;
    return items.find(item => item.key === skinKey && item.weaponKey === weaponKey) || items.find(item => item.weaponKey === weaponKey);
  }

  function createLoadoutUI({root, getUser, getPrimary, weapons, skins, onEquip, onPurchase}) {
    const doc = root.ownerDocument, win = doc.defaultView || global;
    const byId = id => doc.getElementById(id);
    const picker = byId('gear-picker'), grid = byId('gear-grid'), popup = byId('gear-popover');
    const status = byId('loadout-status'), statline = byId('loadout-statline');
    const slotButtons = new Map(), tileButtons = new Map();
    let activeSlot = null, inspected = null, pinned = false, busy = false, closeTimer;
    let hoverTimer, pendingHover, handoff, lastPointer, purchaseFeedback;
    let keyboard = false, ignoreFocus = false, lastPointerType = 'mouse', generation = 0;
    const el = (tag, className='', text) => {
      const node = doc.createElement(tag); node.className = className;
      if (text !== undefined) node.textContent = text;
      return node;
    };
    function icon(kind) {
      const svg = doc.createElementNS('http://www.w3.org/2000/svg','svg');
      svg.setAttribute('viewBox','0 0 32 32'); svg.setAttribute('fill','none');
      svg.setAttribute('stroke','currentColor'); svg.setAttribute('stroke-width','1.5');
      svg.setAttribute('stroke-linejoin','round'); svg.setAttribute('stroke-linecap','round'); svg.setAttribute('aria-hidden','true');
      const path = doc.createElementNS('http://www.w3.org/2000/svg','path');
      path.setAttribute('d',{
        helmet:'M7 21V13a9 9 0 0 1 18 0v8l-5 6h-8z M7 14h18l-3 6H10z',
        chest:'M11 5l5 3 5-3 7 7-4 6v10H8V18l-4-6z M12 13h8v10h-8z',
        gauntlets:'M8 5l9-2 5 8-3 5 2 10-9 3-4-10 2-5z M10 16l9-2 M12 22l7-2',
        boots:'M12 4h12l-2 13 5 7v4H6v-7l5-4z M12 10h11 M6 24h21',
        sidearm:'M4 9h23v7H16l-2 11H7l2-11H4z M17 16v5h-3',
        primary:'M3 13h19v-2h5v3h4v3h-9v4h-6l-1 6h-5l1-10H3z M13 9h6v4',
        lock:'M9 14V9a7 7 0 0 1 14 0v5 M6 14h20v16H6z',
      }[kind] || 'M7 7l18 18 M7 25L25 7');
      svg.append(path); return svg;
    }
    function artwork(item) {
      const art = el('span','gear-art'); art.append(icon(item?.slot));
      if (item && item.kind !== 'none') {
        const img = el('img'); img.alt = ''; img.draggable = false;
        img.dataset.gearKind = item.kind; img.dataset.gearKey = item.key;
        if (item.weaponKey) img.dataset.weaponKey = item.weaponKey;
        art.append(img);
      }
      return art;
    }
    function thumbnails(scope) { scope.dispatchEvent(new win.CustomEvent('loadout:thumbnails',{bubbles:true,detail:{root:scope}})); }
    const choices = slot => loadoutItems(getUser(),slot,weapons,skins);
    const equipped = slot => equippedItem(getUser(),slot,getPrimary(),weapons,skins);
    const detailBody=el('div','gear-popover-body');
    const detailFooter=el('footer','gear-popover-footer');
    const detailAction=el('button','gear-item-action');detailAction.type='button';
    detailAction.addEventListener('click',()=>{
      if(inspected)return inspected.owned?equip(inspected):purchase(inspected);
    });
    const detailCost=el('span','gear-cost-note');
    const detailStatus=el('span','gear-purchase-status');detailStatus.setAttribute('role','status');
    const detailFeedback=el('div','gear-action-feedback');detailFeedback.append(detailCost,detailStatus);
    detailFooter.append(detailAction,detailFeedback);
    const dismiss=el('button','gear-popover-close','×');dismiss.type='button';dismiss.setAttribute('aria-label','Close item details');
    dismiss.addEventListener('click',()=>{
      const tile=tileButtons.get(inspected?.id);
      hideDetails();ignoreFocus=true;tile?.focus();ignoreFocus=false;
    });
    popup.append(dismiss,detailBody,detailFooter);

    function say(message, error=false) { status.textContent = message; status.classList.toggle('is-error',error); }
    function keepOpen() { win.clearTimeout(closeTimer);closeTimer=undefined; }
    function inControls(target) { return root.contains(target) && !!target?.closest?.('.equipment-rail, .gear-picker, .gear-popover'); }
    function scheduleClose(delay=80) {
      keepOpen(); closeTimer = win.setTimeout(() => {
        closeTimer=undefined;
        if (!pinned && !(keyboard && inControls(doc.activeElement))) close();
      },delay);
    }
    function cancelHover(node) {
      if(node && pendingHover?.node!==node)return;
      win.clearTimeout(hoverTimer);pendingHover=null;
    }
    function startHandoff(event,panel) {
      const point=pointerPosition(event);
      if(!point||panel.hidden||handoff?.panel===panel)return;
      const triangle=handoffTriangle(lastPointer||point,panel.getBoundingClientRect());
      handoff=triangle?{...triangle,panel,until:win.performance.now()+HOVER_HANDOFF_MS}:null;
    }
    function followHandoff(event) {
      if(!handoff)return false;
      const point=pointerPosition(event);
      const {origin,axis,span,min,max,progress,until}=handoff;
      if(point&&win.performance.now()<until) {
        const advance=(point[axis]-origin[axis])*Math.sign(span);
        const fraction=advance/Math.abs(span);
        const cross=point[1-axis]-origin[1-axis];
        if(advance>=progress-1 && fraction>=0 && fraction<=1 &&
          cross>=(min-origin[1-axis])*fraction-2 && cross<=(max-origin[1-axis])*fraction+2) {
          handoff.progress=Math.max(progress,advance);
          return true;
        }
      }
      handoff=null;
      return false;
    }
    function handoffDelay() {
      return Math.max(0,handoff.until-win.performance.now());
    }
    function queueHover(delay) {
      win.clearTimeout(hoverTimer);
      hoverTimer=win.setTimeout(()=>{
        const next=pendingHover;
        pendingHover=null;handoff=null;
        next?.show();
      },delay);
    }
    function requestHover(node,event,show,delay) {
      keepOpen();cancelHover();
      const crossing=followHandoff(event);
      if(!crossing&&!delay){show();return;}
      pendingHover={node,show};
      queueHover(crossing?Math.min(HOVER_SETTLE_MS,handoffDelay()):delay);
    }
    function leaveToward(event,panel) {
      if(panel?.contains(event.relatedTarget))return;
      if(panel)startHandoff(event,panel);
      scheduleClose(followHandoff(event)?handoffDelay():80);
    }
    function hideDetails() {
      cancelHover();handoff=null;inspected = null; pinned = false; popup.hidden = true;
      for (const tile of tileButtons.values()) tile.classList.remove('is-previewed');
    }
    function close(restoreFocus=false) {
      keepOpen(); const previous = activeSlot; activeSlot = null;lastPointer=null;
      picker.hidden = true; picker.classList.remove('is-open'); hideDetails();
      for (const button of slotButtons.values()) button.setAttribute('aria-expanded','false');
      if (restoreFocus && previous) { ignoreFocus = true; slotButtons.get(previous).focus(); ignoreFocus = false; }
    }
    function positionPicker() {
      if (!activeSlot) return;
      const rect = slotButtons.get(activeSlot).getBoundingClientRect(), right = armor.SLOTS.includes(activeSlot);
      const width = picker.offsetWidth, detailWidth = Math.min(popup.offsetWidth||284,win.innerWidth-24);
      const x = right ? rect.left-width-12 : rect.right+12;
      const left = Math.max(12,Math.min(win.innerWidth-width-12,x));
      const before=left-detailWidth-12, after=left+width+12;
      let detailX=right?before:after;
      if(detailX<12||detailX+detailWidth>win.innerWidth-12)detailX=right?after:before;
      const stacked=win.innerWidth<660||detailX<12||detailX+detailWidth>win.innerWidth-12;
      picker.classList.toggle('is-stacked',stacked);
      popup.classList.toggle('is-stacked',stacked);
      picker.style.left = `${stacked?(win.innerWidth-width)/2:left}px`;
      picker.style.top = `${stacked?12:Math.max(12,Math.min(win.innerHeight-picker.offsetHeight-12,rect.top-34))}px`;
      picker.style.setProperty('--roll-from',right?'6px':'-6px');
      picker.style.setProperty('--roll-origin',right?'right center':'left center');
      popup.style.left = `${stacked?(win.innerWidth-detailWidth)/2:detailX}px`;
      positionDetails();
    }
    function positionDetails() {
      if (popup.hidden) return;
      const bottom=win.innerHeight-popup.offsetHeight-12;
      const top=Number.parseFloat(picker.style.top);
      popup.style.top = `${Math.max(12,popup.classList.contains('is-stacked')?bottom:Math.min(bottom,top))}px`;
    }
    function renderSlots() {
      for (const [slot,button] of slotButtons) {
        const item = equipped(slot);
        button.replaceChildren(artwork(item));
        button.classList.toggle('is-empty',item?.kind==='none');
        button.classList.toggle('is-exotic',item?.rarity==='exotic');
        button.dataset.itemId = item?.id || '';
        button.setAttribute('aria-label',`${SLOT_LABELS[slot]}: ${item?.name || 'Unequipped'}${item?.rarity==='exotic'?', exotic':''}. Choose equipment.`);
      }
      const stats = armor.statsForItems(armor.equippedItems(getUser()?.armor));
      statline.replaceChildren(el('strong','','Armor bonuses'));
      let count=0;
      for (const key of Object.keys(armor.STATS)) if (stats[key]) {
        const entry=el('span'); entry.append(el('b','',`+${armor.formatStat(key,stats[key])}`),el('span','',armor.STATS[key].name));
        statline.append(entry); count++;
      }
      if (stats.airDash) { statline.append(el('span','','Shift · Air dash')); count++; }
      if (stats.grenadeRefill) { statline.append(el('span','',`Grenades refill every ${armor.GRENADE_REFILL_MS/1000}s`)); count++; }
      if (!count) statline.append(el('span','','Equip armor for bonuses in PvE and perk-enabled PvP.'));
      thumbnails(root);
    }
    function renderGrid() {
      if (!activeSlot) return;
      cancelHover();handoff=null;
      const focusId = doc.activeElement?.dataset?.itemId;
      grid.replaceChildren(); tileButtons.clear();
      const current = equipped(activeSlot);
      const grouped = activeSlot === 'primary';
      const columns = grouped ? 6 : 4;
      const rows = [];
      let list = grid, weaponKey, row;
      picker.classList.toggle('has-weapon-groups',grouped);
      grid.setAttribute('role',grouped ? 'group' : 'list');
      grid.style.setProperty('--gear-columns', String(columns));
      for (const item of choices(activeSlot)) {
        if (grouped && item.weaponKey !== weaponKey) {
          weaponKey = item.weaponKey;
          const section = el('div','gear-family');
          const heading = el('h4','gear-family-title',weapons[weaponKey].name);
          heading.id = `gear-family-${weaponKey}`;
          list = el('div','gear-family-tiles');
          list.setAttribute('role','list');
          list.setAttribute('aria-labelledby',heading.id);
          section.append(heading,list);
          grid.append(section);
          row = null;
        }
        if (!row || row.length === columns) { row = []; rows.push(row); }
        const rowIndex = rows.length - 1, columnIndex = row.length;
        const cell=el('div'); cell.setAttribute('role','listitem');
        const button=el('button','gear-tile'); button.type='button'; button.dataset.itemId=item.id;
        button.classList.toggle('is-locked',!item.owned); button.classList.toggle('is-exotic',item.rarity==='exotic');
        button.setAttribute('aria-label',`${item.name}, ${item.type}${!item.owned?', locked':''}`);
        button.setAttribute('aria-pressed',String(item.id===current?.id));
        button.setAttribute('aria-controls','gear-popover'); button.setAttribute('aria-haspopup','dialog');
        button.append(artwork(item));
        if (!item.owned || item.id===current?.id) {
          const mark=el('span','gear-tile-mark');mark.setAttribute('aria-hidden','true');
          if(item.owned)mark.textContent='✓';else mark.append(icon('lock'));
          button.append(mark);
        }
        button.addEventListener('pointerenter',event=>{
          if(event.pointerType==='touch'||pinned)return;
          keyboard=false;requestHover(button,event,()=>showDetails(item),30);
        });
        button.addEventListener('pointerleave',event=>{
          cancelHover(button);
          if(!pinned&&inspected?.id===item.id)startHandoff(event,popup);
        });
        button.addEventListener('focus',()=>{
          if(keyboard&&!ignoreFocus){cancelHover();handoff=null;pinned=false;showDetails(item);}
        });
        button.addEventListener('pointerdown',event=>{lastPointerType=event.pointerType;});
        button.addEventListener('click',()=>{
          keepOpen();cancelHover();handoff=null;
          if(!item.owned || lastPointerType==='touch'){
            pinned=true;showDetails(item);return;
          }
          return equip(item);
        });
        button.addEventListener('keydown',event=>{
          if (event.key==='ArrowUp' || event.key==='ArrowDown') {
            event.preventDefault(); keyboard=true;
            const next=rows[rowIndex + (event.key==='ArrowUp'?-1:1)];
            next?.[Math.min(columnIndex,next.length-1)].focus();
          } else if (event.key==='ArrowLeft' || event.key==='ArrowRight') {
            event.preventDefault(); keyboard=true;
            const nodes=[...tileButtons.values()];
            nodes[nodes.indexOf(button) + (event.key==='ArrowLeft'?-1:1)]?.focus();
          }
          if(event.key==='Enter'||event.key===' '){lastPointerType='keyboard';keyboard=true;}
        });
        row.push(button);tileButtons.set(item.id,button);cell.append(button);list.append(cell);
      }
      if(focusId && tileButtons.has(focusId))tileButtons.get(focusId).focus();
      thumbnails(grid);
    }
    function open(slot, focusGrid=false) {
      if(!getUser())return;
      keepOpen();cancelHover();handoff=null;
      if(activeSlot!==slot){hideDetails();activeSlot=slot;renderGrid();}
      byId('gear-picker-title').textContent=SLOT_LABELS[slot];
      for(const [key,button] of slotButtons)button.setAttribute('aria-expanded',String(key===slot));
      picker.hidden=false;positionPicker();thumbnails(picker);
      win.requestAnimationFrame(()=>{if(activeSlot)picker.classList.add('is-open');});
      if(focusGrid)[...tileButtons.values()][0]?.focus();
    }
    function showDetails(item) {
      if(!activeSlot || item.slot!==activeSlot)return;
      const opening=popup.hidden;
      const changedItem=inspected?.id!==item.id;
      inspected=item;popup.hidden=false;
      popup.classList.toggle('is-exotic',item.rarity==='exotic');
      for(const [id,button] of tileButtons)button.classList.toggle('is-previewed',id===item.id);
      const preview=el('div','gear-preview-art');preview.append(artwork(item));
      const copy=el('div','gear-popover-copy');
      const title=el('h3','',item.name);title.id='gear-item-name';popup.setAttribute('aria-labelledby',title.id);
      copy.append(title,el('span','gear-item-type',item.type),el('p','gear-description',item.description));
      if(item.kind==='armor') {
        const statRows=el('div','gear-item-stats'), current=equipped(activeSlot)?.stats||{};
        const values=item.stats || item.ranges;
        for(const key of Object.keys(armor.STATS)) {
          if(!values?.[key] && !current[key])continue;
          const row=el('div','gear-item-stat');
          const range=item.ranges?.[key];
          const value=item.stats ? armor.formatStat(key,item.stats[key]||0) : range ?
            (range[0]===range[1]?armor.formatStat(key,range[0]):`${range[0]}–${armor.formatStat(key,range[1])}`) : '0';
          row.append(el('span','',armor.STATS[key].name),el('strong','',value));
          const delta=item.stats ? Math.round(((item.stats[key]||0)-(current[key]||0))*1000)/1000 : 0;
          row.append(el('small',delta>0?'better':delta<0?'worse':'',delta?`${delta>0?'+':''}${delta}`:''));statRows.append(row);
        }
        const rollsStats=Object.values(item.ranges||{}).some(([low,high])=>low!==high);
        copy.append(statRows,el('p','gear-item-note',item.owned?'Bonuses apply in PvE and perk-enabled PvP. Changes apply next match.':item.rarity==='exotic'?'One exotic armor piece at a time. Bonuses apply in PvE and perk-enabled PvP.':`Unlocks this piece. ${rollsStats?'Stats roll once when purchased.':'Fixed stat bonuses.'} Bonuses apply in PvE and perk-enabled PvP.`));
      }
      detailBody.replaceChildren(preview,copy);
      if(changedItem)detailBody.scrollTop=0;
      if(opening)positionDetails();
      updateBalance();thumbnails(detailBody);
    }
    function updateBalance() {
      if(!inspected)return;
      const item=inspected;
      const isCurrent=equipped(item.slot)?.id===item.id;
      const missing=item.owned?0:Math.max(0,item.price-(getUser()?.currencies?.Coins||0));
      const feedback=purchaseFeedback?.key===item.key?purchaseFeedback:null;
      detailAction.textContent=feedback?.pending?'Purchasing…':item.owned?
        (isCurrent?'Equipped':item.kind==='none'?'Unequip':'Equip'):item.strikeDrop?'Strike exclusive':`Buy ${number(item.price)} Coins`;
      detailAction.disabled=busy||isCurrent||missing>0||!!item.strikeDrop&&!item.owned;
      detailCost.textContent=missing>0?`${number(missing)} more Coins needed`:'';
      detailCost.hidden=missing===0;
      detailStatus.textContent=feedback?.message||'';
      detailStatus.classList.toggle('is-error',feedback?.error===true);
      detailStatus.hidden=!feedback?.message;
    }
    function fly(art, from, to) {
      if(!art || !from.width || !to.width)return;
      const ghost=el('div','gear-swap-ghost');ghost.append(art.cloneNode(true));
      Object.assign(ghost.style,{left:`${from.left}px`,top:`${from.top}px`,width:`${from.width}px`,height:`${from.height}px`});
      doc.body.append(ghost);
      const animation=ghost.animate?.([
        {transform:'translate(0,0) scale(1)',opacity:.98},
        {transform:`translate(${to.left-from.left}px,${to.top-from.top}px) scale(${to.width/from.width},${to.height/from.height})`,opacity:1},
      ],{duration:320,easing:'cubic-bezier(.2,.8,.2,1)',fill:'forwards'});
      if(!animation){ghost.remove();return Promise.resolve();}
      return animation.finished.catch(()=>{}).then(()=>ghost.remove());
    }
    async function equip(item) {
      if(busy || !item.owned || equipped(item.slot)?.id===item.id)return;
      const token=generation,slot=slotButtons.get(item.slot);
      const source=tileButtons.get(item.id),from=source?.getBoundingClientRect(),target=slot.getBoundingClientRect();
      const newArt=source?.querySelector('.gear-art')?.cloneNode(true);
      busy=true;root.setAttribute('aria-busy','true');say('Equipping…');updateBalance();
      try {
        await onEquip(item);
        if(token!==generation)return;
        render();say(item.kind==='none'?`${SLOT_LABELS[item.slot]} unequipped`:`${item.name} equipped`);
        const reduced=win.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        if(!reduced && activeSlot===item.slot && from && root.offsetParent!==null) {
          slot.classList.add('is-swapping');
          await fly(newArt,from,target);
          slot.classList.remove('is-swapping');
        }
      } catch(error) { if(token===generation)say(error.message||'Could not equip. Try again.',true); }
      finally { busy=false;root.removeAttribute('aria-busy');updateBalance(); }
    }
    async function purchase(item) {
      if(busy||item.owned||item.strikeDrop)return;
      if((getUser()?.currencies?.Coins||0)<item.price){updateBalance();return;}
      const token=generation;
      keepOpen();cancelHover();handoff=null;pinned=true;
      purchaseFeedback={key:item.key,pending:true};
      busy=true;root.setAttribute('aria-busy','true');say('Purchasing…');updateBalance();
      try {
        await onPurchase(item);if(token!==generation)return;
        const purchased=choices(item.slot).find(value=>value.key===item.key&&value.owned);
        if(!purchased)throw new Error('Could not confirm the purchase. Try again.');
        purchaseFeedback={key:item.key,message:`${item.name} unlocked`};
        render();say(purchaseFeedback.message);
      } catch(error) {
        if(token===generation) {
          purchaseFeedback={key:item.key,error:true,message:error.message||'Purchase failed. Try again.'};
          say(purchaseFeedback.message,true);
        }
      } finally {busy=false;root.removeAttribute('aria-busy');updateBalance();}
    }
    function render() {
      const previous=inspected;renderSlots();
      if(activeSlot) {
        renderGrid();positionPicker();
        if(previous){const items=choices(activeSlot);
          const next=items.find(item=>item.id===previous.id)||items.find(item=>item.key===previous.key);
          if(next)showDetails(next);else hideDetails();}
      }
    }
    for(const side of ['weapons','armor']) {
      const rail=byId(`loadout-${side}-rail`);rail.append(el('h2','',side==='weapons'?'Weapons':'Armor'));
      for(const slot of side==='weapons'?['primary','sidearm']:armor.SLOTS) {
        const wrap=el('div','equipment-slot-wrap'),button=el('button','equipment-slot');
        button.type='button';button.dataset.slot=slot;button.setAttribute('aria-expanded','false');button.setAttribute('aria-controls','gear-picker');
        wrap.append(button,el('span','equipment-slot-label',SLOT_LABELS[slot]));rail.append(wrap);slotButtons.set(slot,button);
        wrap.addEventListener('pointerenter',event=>{
          if(event.pointerType!=='touch'&&(!pinned||activeSlot!==slot)) {
            keyboard=false;requestHover(wrap,event,()=>open(slot),0);
          }
        });
        wrap.addEventListener('pointerleave',event=>{
          cancelHover(wrap);
          if(activeSlot===slot)leaveToward(event,picker);
        });
        button.addEventListener('focus',()=>{if(!ignoreFocus&&keyboard)open(slot);});
        button.addEventListener('click',()=>open(slot,keyboard));
        button.addEventListener('keydown',event=>{if(['ArrowRight','ArrowLeft','ArrowDown'].includes(event.key)){event.preventDefault();keyboard=true;open(slot,true);}});
      }
    }
    for(const panel of [picker,popup]) {
      panel.addEventListener('pointerenter',()=>{keepOpen();cancelHover();handoff=null;});
      panel.addEventListener('focusin',()=>{if(keyboard)keepOpen();});
      panel.addEventListener('focusout',event=>{if(keyboard&&!inControls(event.relatedTarget))scheduleClose();});
    }
    picker.addEventListener('pointerleave',event=>leaveToward(event,popup));
    popup.addEventListener('pointerleave',event=>leaveToward(event,picker));
    popup.addEventListener('pointerdown',keepOpen);
    doc.addEventListener('pointermove',event=>{
      if(!activeSlot)return;
      lastPointer=pointerPosition(event);
      if(!handoff)return;
      const progress=handoff.progress;
      const remaining=handoffDelay();
      if(!followHandoff(event)) {
        if(pendingHover)queueHover(0);
        if(closeTimer!==undefined)scheduleClose(Math.min(80,remaining));
      } else if(pendingHover&&handoff.progress>progress+1) {
        // A deliberate pause selects the hovered tile, even inside the triangle.
        queueHover(Math.min(HOVER_SETTLE_MS,handoffDelay()));
      }
    });
    byId('gear-picker-close').addEventListener('click',()=>close(true));
    doc.addEventListener('keydown',event=>{
      if(event.key==='Tab'){keyboard=true;lastPointerType='keyboard';cancelHover();handoff=null;}
      if(event.key==='Escape'&&activeSlot){event.preventDefault();close(true);}
    });
    doc.addEventListener('pointerdown',event=>{
      keyboard=false;cancelHover();handoff=null;
      if(activeSlot&&!inControls(event.target))close();
    });
    win.addEventListener('resize',()=>{cancelHover();handoff=null;positionPicker();});
    win.addEventListener('scroll',event=>{if(activeSlot&&!picker.contains(event.target)&&!popup.contains(event.target))close();},true);
    return {render,updateBalance,close,clear(){generation++;purchaseFeedback=null;close();say('');},appearance:()=>armor.appearance(armor.equippedItems(getUser()?.armor))};
  }
  global.createLoadoutUI=createLoadoutUI;
  if(typeof module!=='undefined'&&module.exports)module.exports={createLoadoutUI,loadoutItems,equippedItem,SLOT_LABELS,ALL_SLOTS};
})(typeof globalThis!=='undefined'?globalThis:this);
