// Adds a Buy/Sell button to every order row of the resource popup
// (#!/market/all/shardN/RESOURCE). Buy is shown on sell orders, Sell on buy
// orders. The deal is executed through the in-game console using the room
// typed into the popup's native "Target room" input.

module.exports.init = function(){
    // Capture phase on document runs before the row's own (Angular) click
    // handlers, so clicking the button never also triggers row behaviour.
    if (window.__scMarketDealClick){
        document.removeEventListener('click', window.__scMarketDealClick, true);
    }
    window.__scMarketDealClick = function(e){
        var btn = e.target && e.target.closest ? e.target.closest('button.sc-deal-btn') : null;
        if (!btn){
            return;
        }
        e.preventDefault();
        e.stopPropagation();
        if (!btn.disabled){
            module.exports.onDealClick(btn);
        }
    };
    document.addEventListener('click', window.__scMarketDealClick, true);

    // Show how much of the popup's resource the target room's terminal holds.
    if (window.__scMarketDealInput){
        document.removeEventListener('input', window.__scMarketDealInput, true);
    }
    window.__scMarketDealInput = function(e){
        if (!e.target || !e.target.matches || !e.target.matches('app-dlg-resource-orders header .room input:not(.sc-deal-amount)')){
            return;
        }
        clearTimeout(module.exports.inputTimer);
        module.exports.inputTimer = setTimeout(function(){
            module.exports.inputTimer = null;
            module.exports.updateTerminalAmount();
        }, 400);
    };
    document.addEventListener('input', window.__scMarketDealInput, true);

    // The popup re-renders its rows on sort, refresh and shard switch, so
    // keep decorating whatever is currently in the DOM. Only do work while
    // the popup is actually open.
    if (!module.exports.observer){
        var scheduled = false;
        module.exports.observer = new MutationObserver(function(){
            if (scheduled || !document.querySelector('app-dlg-resource-orders')){
                return;
            }
            scheduled = true;
            requestAnimationFrame(function(){
                scheduled = false;
                module.exports.decorate();
            });
        });
        module.exports.observer.observe(document.body, {childList: true, subtree: true});
    }

    module.exports.update();
}

module.exports.update = function(){
    module.exports.decorate();
}

module.exports.getTableType = function(table){
    var header = table.previousElementSibling;
    var text = header ? header.textContent.trim().toLowerCase() : '';

    if (text.startsWith('selling')){
        return 'buy';
    }
    if (text.startsWith('buying')){
        return 'sell';
    }
    return undefined;
}

module.exports.decorate = function(){
    var tables = document.querySelectorAll('app-dlg-resource-orders app-market-table-orders');

    for (var t = 0; t < tables.length; t++){
        var table = tables[t];
        var type = module.exports.getTableType(table);

        if (!type){
            continue;
        }

        var headerRow = table.querySelector('mat-header-row');
        if (headerRow && !headerRow.querySelector('.sc-deal-cell')){
            var headCell = document.createElement('mat-header-cell');
            headCell.className = 'mat-header-cell sc-deal-cell';
            headCell.style.cssText = 'flex: 0 0 60px;';
            headerRow.appendChild(headCell);
        }

        var rows = table.querySelectorAll('mat-row');
        for (var r = 0; r < rows.length; r++){
            var row = rows[r];
            var existing = row.querySelector('.sc-deal-cell');

            if (existing){
                continue;
            }

            var cell = document.createElement('mat-cell');
            cell.className = 'mat-cell sc-deal-cell';
            cell.style.cssText = 'flex: 0 0 60px;justify-content: flex-end;';

            var btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'sc-deal-btn';
            btn.dataset.type = type;
            btn.textContent = type === 'buy' ? 'Buy' : 'Sell';
            btn.style.cssText = 'background:' + (type === 'buy' ? '#2e6b3a' : '#7a3030') +
                ';color:#eee;border:none;border-radius:3px;padding:3px 10px;cursor:pointer;font-size:12px;';

            cell.appendChild(btn);
            row.appendChild(cell);
        }
    }

    // Covers the popup being re-rendered (shard/resource switch) while a
    // room is already typed in. No-op when nothing changed. Skipped while
    // the user is still typing so a half-typed room isn't fetched.
    if (!module.exports.inputTimer){
        module.exports.updateTerminalAmount();
    }
}

module.exports.getResource = function(dialog){
    var img = dialog.querySelector('.img[class*="market-resource--"]');
    var match = img ? /market-resource--(\S+)/.exec(img.className) : null;
    if (match){
        return match[1];
    }
    match = /#!\/market\/[^/]+\/shard\d+\/([^/?]+)/.exec(window.location.href);
    return match ? match[1] : undefined;
}

module.exports.terminalCache = {};

// Fetches the terminal store of a room, cached for a few seconds so typing,
// re-renders and resource switches don't spam the API.
module.exports.fetchTerminal = function(room, shard, cb){
    var key = shard + '/' + room;
    var cached = module.exports.terminalCache[key];
    if (cached && Date.now() - cached.time < 10000){
        cb(cached.store);
        return;
    }

    module.ajaxGet(`https://screeps.com/api/game/room-objects?room=${room}&shard=${shard}`, function(data, error){
        if (!data || !data.objects){
            cb(undefined, error || 'request failed');
            return;
        }
        var terminal = data.objects.find(function(o){ return o.type === 'terminal'; });
        var store = terminal ? (terminal.store || {}) : null;
        module.exports.terminalCache[key] = {time: Date.now(), store: store};
        cb(store);
    });
}

// Adds an "Amount:" input right after the native "Target room" input. It
// copies the native input's Angular style-scoping attributes so it looks the
// same. The value lives in module.exports.amount so it survives the popup
// re-rendering its header.
module.exports.ensureAmountInput = function(roomBox, roomInput){
    if (roomBox.querySelector('.sc-deal-amount')){
        return;
    }

    var wrap = document.createElement('span');
    wrap.className = 'sc-deal-amount-box';
    wrap.style.cssText = 'margin-left:10px;white-space:nowrap;';
    wrap.appendChild(document.createTextNode('Amount:'));

    var amountInput = document.createElement('input');
    amountInput.type = 'text';
    amountInput.className = 'sc-deal-amount';
    amountInput.placeholder = '1000, 5k';
    amountInput.title = 'Amount to buy/sell. Whole number, optionally with k/M. Capped at the order\'s available amount.';
    amountInput.value = module.exports.amount || '';
    amountInput.style.width = '80px';

    for (var i = 0; i < roomInput.attributes.length; i++){
        var name = roomInput.attributes[i].name;
        if (name.indexOf('_ngcontent') === 0){
            amountInput.setAttribute(name, '');
            wrap.setAttribute(name, '');
        }
    }

    amountInput.addEventListener('input', function(){
        module.exports.amount = amountInput.value;
    });

    wrap.appendChild(amountInput);
    roomInput.insertAdjacentElement('afterend', wrap);
}

module.exports.updateTerminalAmount = function(force){
    var dialog = document.querySelector('app-dlg-resource-orders');
    var roomBox = dialog ? dialog.querySelector('header .room') : null;
    var input = roomBox ? roomBox.querySelector('input:not(.sc-deal-amount)') : null;

    if (!input){
        return;
    }

    module.exports.ensureAmountInput(roomBox, input);

    var label = roomBox.querySelector('.sc-terminal-amount');
    if (!label){
        label = document.createElement('span');
        label.className = 'sc-terminal-amount';
        // Own line under the inputs: inline it squeezes the "Selling" title.
        label.style.cssText = 'display:block;text-align:right;margin-top:4px;color:#999;font-size:13px;white-space:nowrap;';
        roomBox.appendChild(label);
    }

    var room = input.value.trim().toUpperCase();
    var shard = module.exports.getShard(dialog);
    var resource = module.exports.getResource(dialog);
    var key = `${shard}/${room}/${resource}`;

    if (!force && label.dataset.key === key){
        return;
    }
    label.dataset.key = key;

    if (!room || !/^[WE]\d+[NS]\d+$/.test(room) || !shard || !resource){
        label.textContent = '';
        return;
    }

    if (force){
        delete module.exports.terminalCache[shard + '/' + room];
    }

    label.textContent = 'Terminal: …';
    label.style.color = '#999';

    module.exports.fetchTerminal(room, shard, function(store, error){
        // The input may have changed while the request was in flight.
        if (label.dataset.key !== key){
            return;
        }
        if (store === undefined){
            label.textContent = 'Terminal: error';
            label.style.color = '#c66';
            // Retry later. Not immediately: decorate() runs on every DOM
            // mutation and would hammer a failing endpoint.
            setTimeout(function(){
                if (label.dataset.key === key){
                    delete label.dataset.key;
                    module.exports.updateTerminalAmount();
                }
            }, 10000);
            return;
        }
        if (store === null){
            label.textContent = 'No terminal';
            label.style.color = '#c66';
            return;
        }

        var fmt = new Intl.NumberFormat('en-US');
        var text = `Terminal: ${fmt.format(store[resource] || 0)} ${resource}`;
        if (resource !== 'energy'){
            text += ` · ${fmt.format(store.energy || 0)} energy`;
        }
        label.textContent = text;
        label.style.color = '#ccc';
    });
}

module.exports.getColumnIndex = function(table, title){
    var heads = table.querySelectorAll('mat-header-cell');
    for (var i = 0; i < heads.length; i++){
        if (heads[i].textContent.trim().toLowerCase() === title){
            return i;
        }
    }
    return -1;
}

module.exports.getCellText = function(table, row, title){
    var index = module.exports.getColumnIndex(table, title);
    if (index < 0){
        return '';
    }
    var cells = row.querySelectorAll('mat-cell');
    return cells[index] ? cells[index].textContent.trim() : '';
}

// Parses "12345", "12,345", "12 345", "1.5k", "2M". Returns NaN for
// anything else (negative, decimals without suffix, garbage).
module.exports.parseAmount = function(text){
    var s = String(text).trim().toLowerCase().replace(/[,\s]/g, '');
    var m = /^(\d+(?:\.\d+)?)([km]?)$/.exec(s);
    if (!m){
        return NaN;
    }
    var value = parseFloat(m[1]) * (m[2] === 'k' ? 1e3 : m[2] === 'm' ? 1e6 : 1);
    return Number.isInteger(value) ? value : NaN;
}

// Prefer a shard shown inside the popup (it can switch shards without
// changing the URL), then fall back to the URL.
module.exports.getShard = function(dialog){
    var candidates = dialog.querySelectorAll('.mat-select-value-text, .mat-mdc-select-value-text, [class*="shard"]');
    for (var i = 0; i < candidates.length; i++){
        var match = /\bshard\d+\b/i.exec(candidates[i].textContent);
        if (match){
            return match[0].toLowerCase();
        }
    }
    return module.getCurrentShard();
}

module.exports.onDealClick = function(btn){
    var row = btn.closest('mat-row');
    var table = btn.closest('app-market-table-orders');
    var dialog = btn.closest('app-dlg-resource-orders');

    if (!row || !table || !dialog){
        return;
    }

    var idCell = row.querySelector('mat-cell.mat-column-_id, mat-cell.cdk-column-_id, mat-cell._id');
    var orderId = idCell ? idCell.textContent.trim() : '';

    if (!/^[0-9a-f]{24}$/i.test(orderId)){
        alert('[Screeps SC] Could not read the order id of this row.');
        return;
    }

    var roomInput = dialog.querySelector('header .room input:not(.sc-deal-amount)');
    var room = roomInput ? roomInput.value.trim().toUpperCase() : '';

    if (!room){
        alert('[Screeps SC] Enter a target room (a room with a terminal) first.');
        return;
    }

    if (!/^[WE]\d+[NS]\d+$/.test(room)){
        alert('[Screeps SC] "' + room + '" is not a valid room name.');
        return;
    }

    var shard = module.exports.getShard(dialog);
    if (!shard){
        alert('[Screeps SC] Could not determine the shard of this order.');
        return;
    }

    var available = module.exports.parseAmount(module.exports.getCellText(table, row, 'available'));
    if (isNaN(available)){
        available = 0;
    }

    var priceText = module.exports.getCellText(table, row, 'price');
    var price = parseFloat(priceText.replace(/[^\d.]/g, ''));

    var action = btn.dataset.type === 'buy' ? 'Buy' : 'Sell';
    var amountInput = dialog.querySelector('header .room input.sc-deal-amount');
    var answer = amountInput ? amountInput.value.trim() : '';

    if (!answer){
        alert('[Screeps SC] Enter an amount next to the target room first.');
        if (amountInput){
            amountInput.focus();
        }
        return;
    }

    var amount = module.exports.parseAmount(answer);
    if (!amount || amount <= 0){
        alert('[Screeps SC] Invalid amount: "' + answer + '". Use a whole number, optionally with k/M.');
        return;
    }

    // Lets one amount be reused across orders of different sizes.
    var capped = false;
    if (available && amount > available){
        amount = available;
        capped = true;
    }

    var summary = `${action} ${amount.toLocaleString()} on ${shard} into ${room}`;
    if (capped){
        summary += ` (capped to the order's available amount)`;
    }
    if (!isNaN(price)){
        summary += `\nPrice: ${price}\nTotal: ${(price * amount).toLocaleString(undefined, {maximumFractionDigits: 3})} credits`;
    }
    summary += `\nOrder: ${orderId}\n\nTerminal energy cost applies. Proceed?`;

    if (!confirm('[Screeps SC] ' + summary)){
        return;
    }

    var command = `console.log('[SC] ${action.toLowerCase()} ${orderId} x${amount} -> ${room}: ' + Game.market.deal('${orderId}', ${amount}, '${room}'))`;
    var label = btn.textContent;

    btn.disabled = true;
    btn.textContent = '...';

    module.sendConsoleCommand(command, function(data, error){
        // The deal's return code is only printed to the in-game console;
        // the API response only tells whether the command was accepted.
        var failed = !!error || !data || !!data.error || data.ok !== 1;
        btn.textContent = failed ? 'Error' : 'Queued';
        btn.title = failed ? '' : 'Command accepted. Check the in-game console for the deal result.';
        if (failed){
            console.error('[Screeps-SC] market.deal: console command failed', error || data);
        }else{
            // The deal resolves a tick or two later; refresh the terminal
            // amount twice so slow shards don't leave a stale value cached.
            setTimeout(function(){ module.exports.updateTerminalAmount(true); }, 6000);
            setTimeout(function(){ module.exports.updateTerminalAmount(true); }, 15000);
        }
        setTimeout(function(){
            btn.disabled = false;
            btn.textContent = label;
        }, 1500);
    }, shard);
}
