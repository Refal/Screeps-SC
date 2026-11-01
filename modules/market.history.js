module.exports.init = function(){
    module.getUserId(function(userid){
        // Which side of a deal was ours is read from market.owner/dealer;
        // the room list below is only a fallback for entries without them.
        module.exports.userId = userid;

        module.ajaxGet("https://screeps.com/api/user/rooms?id=" + userid, function(data, error){
            if (data && data.shards){
                module.exports.shards = data.shards;
            }else{
                module.exports.shards = {};
                console.error(data || error);
            }

            module.exports.update();
        });
    });
}

module.exports.update = function(data){
    // The market page was rebuilt as a modern Angular (Material table)
    // component: the old '.market-history ng-scope' controller and
    // '.market-history-description' elements are gone, and the rendered
    // <mat-row> description cell only ever contains generic text ("Market
    // fee", "Resources bought via market order") with none of the
    // room/resource/price detail the old scope exposed. That detail is only
    // in the network response, so re-fetch the exact same money-history
    // request the page itself just made (URL captured by background.js from
    // the intercepted request) instead of reading it out of Angular.
    var historyUrl = (data && data.requestUrl) || module.requestUrl;

    if (!historyUrl){
        console.error("[Screeps-SC] market.history: no money-history request URL available to replay.");
        return;
    }

    // Mark this as our own replay so background.js's onCompleted listener
    // doesn't treat it as a fresh money-history request and re-trigger
    // update() on it, which would fetch again forever.
    var replayUrl = historyUrl + (historyUrl.indexOf('?') === -1 ? '?' : '&') + '_scNoTrigger=1';

    module.ajaxGet(replayUrl, function(response, error){
        var list = response && response.list;

        if (!list){
            console.error("[Screeps-SC] market.history: unexpected money-history response shape.", response || error);
            return;
        }

        // Rows are matched to history entries by shard/tick/change rather
        // than by position: the rendered table and the replayed response
        // don't reliably line up index-for-index. Entries from every
        // response are kept, since the table can re-render a previously
        // loaded page without making a new request.
        list.forEach(function(historyObj){
            var key = module.exports.entryKey(historyObj.shard || "shard0", historyObj.tick, historyObj.change);
            if (key){
                module.exports.entriesByKey[key] = historyObj;
            }
        });

        module.exports.observeTable();
        module.exports.annotateRows();
    });
}

module.exports.entriesByKey = {};

// Angular reuses <mat-row>s and rewrites their cells whenever the table's data
// changes (paging, re-sorting, revisiting a cached page), which doesn't always
// come with a money-history request. Re-run the (idempotent) pass on any DOM
// change so annotations always follow the row's current data.
module.exports.observeTable = function(){
    if (module.exports.observer){
        return;
    }
    var scheduled = false;
    module.exports.observer = new MutationObserver(function(){
        if (scheduled){
            return;
        }
        scheduled = true;
        setTimeout(function(){
            scheduled = false;
            module.exports.annotateRows();
        }, 50);
    });
    module.exports.observer.observe(document.body, {childList: true, subtree: true, characterData: true});
}

module.exports.annotateRows = function(){
    module.exports.addStyle();
    module.exports.formatDetails();

    var rows = document.querySelectorAll('app-market-table-history mat-row');

    for(var i = 0; i < rows.length; i++){
        module.exports.formatNumberCell(rows[i].querySelector('.cdk-column-balance'));
        module.exports.formatNumberCell(rows[i].querySelector('.cdk-column-change'));

        var descriptionCell = rows[i].querySelector('.cdk-column-description');
        if (!descriptionCell){
            continue;
        }

        var key = module.exports.rowKey(rows[i]);
        var historyObj = key && module.exports.entriesByKey[key];
        var annotate = historyObj && historyObj.market && (historyObj.type == "market.buy" || historyObj.type == "market.sell");

        var shard = annotate && (historyObj.shard || "shard0");
        var sides = annotate && module.exports.myRooms(historyObj.market, shard);
        var worldSize = annotate && sides.dealer ? module.exports.getWorldSize(shard) : undefined;
        // Redo the cell once we learn which room is ours or the world size
        // arrives, not only when the row's entry changes.
        var stamp = annotate && `${key}|${sides.mine || ''}|${worldSize || ''}`;

        if (descriptionCell.dataset.scKey){
            if (annotate && descriptionCell.dataset.scKey === stamp){
                continue; // already annotated for this entry
            }
            module.exports.restoreCell(descriptionCell);
        }

        if (!annotate){
            continue;
        }

        var market = historyObj.market;
        var type = market.resourceType;
        var sold = historyObj.type == "market.sell";
        var price = Number(market.price).toLocaleString('en-US', {minimumFractionDigits: 3, maximumFractionDigits: 3});

        var resourceIcon = `<a href="#!/market/all/${shard}/${type}"><img src="https://s3.amazonaws.com/static.screeps.com/upload/mineral-icons/${type}.png" style="margin:0;vertical-align:middle"></a>`;

        var html = `<span class="${sold ? 'sc-sold' : 'sc-bought'}">${sold ? 'Sold' : 'Bought'}</span>
            ${resourceIcon}
            <b class="sc-qty">${Number(market.amount).toLocaleString('en-US')} ${module.exports.nameOf(type)}</b>
            <span class="sc-price">@ ${price} Cr</span>`;

        if (sides.mine){
            html += ` <span class="sc-room">in <a href="#!/room/${shard}/${sides.mine}">${sides.mine}</a></span>`;
        }

        // Transfer energy is paid by whoever called deal(), not the order owner.
        if (sides.dealer){
            var transactionCost = module.exports.calcTransactionCost(market.amount, market.roomName, market.targetRoomName, worldSize);
            html += ` <span class="sc-cost" title="Transfer energy you paid">-${transactionCost.toLocaleString('en-US')}
                <a href="#!/market/all/${shard}/energy"><img src="https://s3.amazonaws.com/static.screeps.com/upload/mineral-icons/energy.png" style="margin:0;vertical-align:middle"></a></span>`;
        }

        var title = `${sold ? 'To' : 'From'} ${sides.other || '?'}${market.npc ? ' (NPC)' : ''}`;

        module.exports.annotateCell(descriptionCell, stamp, html, title);
    }
}

// Which room was ours in this deal: the order owner's room is roomName, the
// dealer's is targetRoomName. Falls back to the current room list when the
// entry doesn't carry owner/dealer ids (that misses rooms lost since).
module.exports.myRooms = function(market, shard){
    var userId = module.exports.userId;

    if (userId && market.owner === userId){
        return {mine: market.roomName, other: market.targetRoomName, dealer: false};
    }
    if (userId && market.dealer === userId){
        return {mine: market.targetRoomName, other: market.roomName, dealer: true};
    }

    var myRooms = (module.exports.shards && module.exports.shards[shard]) || [];
    if (myRooms.includes(market.targetRoomName)){
        return {mine: market.targetRoomName, other: market.roomName, dealer: true};
    }
    if (myRooms.includes(market.roomName)){
        return {mine: market.roomName, other: market.targetRoomName, dealer: false};
    }
    return {mine: null, other: null, dealer: false};
}

module.exports.worldSizes = {};

// Shard width, needed because transfer distance wraps at the world edge.
// Fetched once per shard; rows re-render when it arrives.
module.exports.getWorldSize = function(shard){
    var sizes = module.exports.worldSizes;

    if (sizes[shard] === undefined){
        sizes[shard] = null; // pending
        module.ajaxGet("https://screeps.com/api/game/world-size?shard=" + shard, function(data, error){
            if (data && data.width){
                sizes[shard] = data.width;
                module.exports.annotateRows();
            }else{
                console.error("[Screeps-SC] market.history: world-size request failed.", data || error);
            }
        });
    }

    return sizes[shard] || undefined;
}

module.exports.nameOf = function(type){
    var names = {
        energy: 'Energy', power: 'Power', ops: 'Ops',
        H: 'Hydrogen', O: 'Oxygen', U: 'Utrium', L: 'Lemergium', K: 'Keanium',
        Z: 'Zynthium', X: 'Catalyst', G: 'Ghodium',
        pixel: 'Pixel', cpuUnlock: 'CPU Unlock', accessKey: 'Access Key'
    };

    if (names[type]){
        return names[type];
    }
    // Compounds keep their formula (OH, XGHO2…); commodities get title case.
    if (/^[A-Z]/.test(type)){
        return type;
    }
    return type.replace(/_/g, ' ').replace(/\b\w/g, function(c){ return c.toUpperCase(); });
}

module.exports.addStyle = function(){
    if (document.getElementById('sc-history-style')){
        return;
    }
    var style = document.createElement('style');
    style.id = 'sc-history-style';
    style.textContent = `
        .sc-desc{display:inline-flex;align-items:center;gap:6px;white-space:nowrap}
        .sc-desc .sc-qty{font-weight:600;color:#e0e0e0}
        .sc-desc .sc-sold{color:#79c879}
        .sc-desc .sc-bought{color:#e07b7b}
        .sc-desc .sc-price{opacity:.65;font-size:.92em}
        .sc-desc .sc-room{opacity:.8}
        .sc-desc .sc-cost{color:#ff8f8f}
        .sc-desc .sc-room a{color:#8a9bff;text-decoration:none}
        .sc-desc .sc-room a:hover{text-decoration:underline}
    `;
    (document.head || document.documentElement).appendChild(style);
}

// Balance/Change cells are bare text nodes that Angular keeps rewriting in
// place, so the original is hidden via font-size:0 and a formatted span is
// overlaid. rawText() reads only the original text node, never our span.
module.exports.rawText = function(cell){
    if (!cell){
        return '';
    }
    return Array.from(cell.childNodes)
        .filter(function(n){ return n.nodeType === 3; })
        .map(function(n){ return n.textContent; })
        .join('').trim();
}

module.exports.formatNumberCell = function(cell){
    if (!cell){
        return;
    }
    var raw = module.exports.rawText(cell);
    var span = cell.querySelector('.sc-num');
    if (!raw || isNaN(Number(raw))){
        // Row reused for something we can't format: show the original again.
        if (span){
            span.remove();
            cell.style.fontSize = '';
            delete cell.dataset.scNum;
        }
        return;
    }
    if (cell.dataset.scNum === raw){
        return;
    }
    if (!span){
        span = document.createElement('span');
        span.className = 'sc-num';
        cell.appendChild(span);
    }
    span.style.fontSize = cell.dataset.scFs || (cell.dataset.scFs = getComputedStyle(cell).fontSize);
    cell.style.fontSize = '0';
    span.textContent = Math.round(Number(raw)).toLocaleString('en-US');
    span.title = Number(raw).toLocaleString('en-US', {minimumFractionDigits: 3, maximumFractionDigits: 3}) + ' Cr (' +
        Number(raw).toLocaleString('en-US', {notation: 'compact', maximumFractionDigits: 3}) + ')';
    cell.dataset.scNum = raw;
}

// Expanded row details: <span class="_fail|_ok">-4816.000</span> <span>(10968725733.831)</span>
// → "-4,816 (10,968,725,734)", exact values kept in the hover title.
module.exports.formatDetails = function(){
    var balances = document.querySelectorAll('app-market-transaction-details .balance');

    for (var i = 0; i < balances.length; i++){
        var spans = balances[i].querySelectorAll(':scope > span');

        for (var j = 0; j < spans.length; j++){
            var span = spans[j];
            var isTotal = /^\s*\(/.test(span.textContent);
            var raw = span.textContent.replace(/[(),\s]/g, '');

            if (!/^-?\d+(\.\d+)?$/.test(raw) || span.dataset.scDone === raw){
                continue;
            }
            span.title = Number(raw).toLocaleString('en-US', {minimumFractionDigits: 3, maximumFractionDigits: 3});
            var text = Math.round(Number(raw)).toLocaleString('en-US');
            span.textContent = isTotal ? `(${text})` : text;
            span.style.marginLeft = isTotal ? '5px' : '';
            span.dataset.scDone = span.textContent.replace(/[(),\s]/g, '');
        }
    }
}

module.exports.entryKey = function(shard, tick, change){
    var changeNum = typeof change === "number" ? change : parseFloat(change);
    if (tick === undefined || tick === null || tick === "" || isNaN(changeNum)){
        return null;
    }
    return `${shard}|${tick}|${Math.round(changeNum * 1000)}`;
}

// Reads a cell of a row by its cdk column class, falling back to the
// position of the matching header cell.
module.exports.rowCellText = function(row, column, headerText){
    var cell = row.querySelector('.cdk-column-' + column);
    if (!cell){
        var headers = Array.from(document.querySelectorAll('mat-header-cell, .mat-header-cell'));
        var index = headers.findIndex(function(h){ return h.textContent.trim().toLowerCase() === headerText.toLowerCase(); });
        if (index !== -1){
            cell = row.querySelectorAll('mat-cell, .mat-cell')[index];
        }
    }
    if (!cell){
        return null;
    }
    // Ignore our own injected markup, if any.
    if (cell.querySelector('.sc-num')){
        return module.exports.rawText(cell);
    }
    var orig = cell.querySelector('.sc-orig');
    return (orig || cell).textContent.trim();
}

module.exports.rowKey = function(row){
    var shard = module.exports.rowCellText(row, 'shard', 'Shard') || "shard0";
    var tick = module.exports.rowCellText(row, 'tick', 'Tick');
    var change = module.exports.rowCellText(row, 'change', 'Change');
    if (!tick || !change){
        return null;
    }
    return module.exports.entryKey(shard, tick.replace(/[^\d]/g, ''), change.replace(/\u2212/g, '-').replace(/[^\d.\-]/g, ''));
}

// Hide Angular's original nodes instead of replacing them via innerHTML:
// Angular keeps updating those nodes by reference when it reuses the row for
// different data, so they must stay in the DOM to be restorable.
module.exports.annotateCell = function(cell, key, html, title){
    var orig = document.createElement('span');
    orig.className = 'sc-orig';
    orig.style.display = 'none';
    while (cell.firstChild){
        orig.appendChild(cell.firstChild);
    }
    var desc = document.createElement('span');
    desc.className = 'sc-desc';
    desc.innerHTML = html;
    desc.title = title || '';
    // Following a link shouldn't also expand/collapse the row.
    desc.querySelectorAll('a').forEach(function(a){
        a.addEventListener('click', function(e){ e.stopPropagation(); });
    });
    cell.appendChild(orig);
    cell.appendChild(desc);
    cell.dataset.scKey = key;
}

module.exports.restoreCell = function(cell){
    var desc = cell.querySelector('.sc-desc');
    if (desc){
        desc.remove();
    }
    var orig = cell.querySelector('.sc-orig');
    if (orig){
        while (orig.firstChild){
            cell.insertBefore(orig.firstChild, orig);
        }
        orig.remove();
    }
    delete cell.dataset.scKey;
}

/* taken from @screeps market */
module.exports.calcTransactionCost = function (amount, roomName1, roomName2, worldSize) {

    var distance = module.exports.calcRoomsDistance(roomName1, roomName2, worldSize);

    return Math.ceil(amount*(1-Math.exp(-distance/30)))
}

/* taken from @screeps utils */
module.exports.calcRoomsDistance = function (room1, room2, worldSize) {
    var _exports$roomNameToXY = module.exports.roomNameToXY(room1);

    var _exports$roomNameToXY2 = module.exports._slicedToArray(_exports$roomNameToXY, 2);

    var x1 = _exports$roomNameToXY2[0];
    var y1 = _exports$roomNameToXY2[1];

    var _exports$roomNameToXY3 = module.exports.roomNameToXY(room2);

    var _exports$roomNameToXY4 = module.exports._slicedToArray(_exports$roomNameToXY3, 2);

    var x2 = _exports$roomNameToXY4[0];
    var y2 = _exports$roomNameToXY4[1];

    // Market transfers use the continuous distance, which wraps at the world
    // edge (Game.map.getRoomLinearDistance(a, b, true)).
    var dx = Math.abs(x2 - x1);
    var dy = Math.abs(y2 - y1);
    if (worldSize){
        dx = Math.min(dx, worldSize - dx);
        dy = Math.min(dy, worldSize - dy);
    }
    return Math.max(dx, dy);
}

/* taken from @screeps utils */
module.exports.roomNameToXY = function (name) {

    name = name.toUpperCase();

    var match = name.match(/^(\w)(\d+)(\w)(\d+)$/);
    if (!match) {
        return [undefined, undefined];
    }

    var _match = module.exports._slicedToArray(match, 5);

    var hor = _match[1];
    var x = _match[2];
    var ver = _match[3];
    var y = _match[4];

    if (hor == 'W') {
        x = -x - 1;
    } else {
        x = +x;
    }
    if (ver == 'N') {
        y = -y - 1;
    } else {
        y = +y;
    }
    return [x, y];
};

/* taken from @screeps utils */
module.exports._slicedToArray = (function() {
    function sliceIterator(arr, i) {
        var _arr = [];
        var _n = true;
        var _d = false;
        var _e = undefined;
        try {
            for (var _i = arr[Symbol.iterator](), _s; !(_n = (_s = _i.next()).done); _n = true) {
                _arr.push(_s.value);
                if (i && _arr.length === i) break;
            }
        } catch (err) {
            _d = true;
            _e = err;
        } finally {
            try {
                if (!_n && _i["return"]) _i["return"]();
            } finally {
                if (_d) throw _e;
            }
        }
        return _arr;
    }
    return function(arr, i) {
        if (Array.isArray(arr)) {
            return arr;
        } else if (Symbol.iterator in Object(arr)) {
            return sliceIterator(arr, i);
        } else {
            throw new TypeError("Invalid attempt to destructure non-iterable instance");
        }
    };
})();
