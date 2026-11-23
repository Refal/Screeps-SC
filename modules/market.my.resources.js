module.exports.init = function(){
    module.exports.base = ['energy','H','O','U','L','K','Z','X','G','OH','ZK','UL','power','ops'];
    module.exports.tier1 = ['UH','UO','KH','KO','LH','LO','ZH','ZO','GH','GO'];
    module.exports.tier2 = ['UH2O','UHO2','KH2O','KHO2','LH2O','LHO2','ZH2O','ZHO2','GH2O','GHO2'];
    module.exports.tier3 = ['XUH2O','XUHO2','XKH2O','XKHO2','XLH2O','XLHO2','XZH2O','XZHO2','XGH2O','XGHO2'];
    // Aligned index-for-index with base (energy/H/O/U/L/K/Z/X/G) so raw and
    // compressed forms sit in the same grid row. OH/ZK/UL, power and ops have no
    // compressed form and trail after G in base, past the end of this list —
    // fine since each column renders independently.
    module.exports.compressed = ['battery','reductant','oxidant','utrium_bar','lemergium_bar','keanium_bar','zynthium_bar','purifier','ghodium_melt'];

    // Factory commodities, aligned index-for-index by chain (mechanical,
    // electronical, biological, mystical). The common composite/crystal/
    // liquid chain trails as a 5th row in levels 1-3.
    module.exports.commodityRaw = ['metal','silicon','biomass','mist'];
    module.exports.commodityBasic = ['alloy','wire','cell','condensate'];
    module.exports.commodityLvl1 = ['tube','switch','phlegm','concentrate','composite'];
    module.exports.commodityLvl2 = ['fixtures','transistor','tissue','extract','crystal'];
    module.exports.commodityLvl3 = ['frame','microchip','muscle','spirit','liquid'];
    module.exports.commodityLvl4 = ['hydraulics','circuit','organoid','emanation'];
    module.exports.commodityLvl5 = ['machine','device','organism','essence'];

    module.getUserId(function(userid){
        module.ajaxGet("https://screeps.com/api/user/rooms?id=" + userid, function(data, error){
            if (data && data.shards){
                module.exports.shards = data.shards;
            }else{
                module.exports.shards = {};
                module.exports.shards.shards = {};
                console.error(data || error);
            }

            $('body').on('click', `.market-controls > button`, function () {
                module.exports.fetchResources();
            });

            module.exports.update();
        });
    });
}

module.exports.update = function(){

    if (!window.location.href.startsWith("https://screeps.com/a/#!/market")){
        return;
    }

    // The market view is an app2 Angular app mounted directly under <body>,
    // rendered on top of the old page-content shell — the panel must live
    // inside the app-market element to be visible.
    module.wait(function(){
        return document.getElementsByTagName('app-market').length > 0;
    }, 50, function(error){
        if (error){
            console.error("[Screeps-SC] market.my.resources: app-market element not found");
            return;
        }

        // The wait above can take a few seconds — if the user has navigated
        // away in the meantime, don't insert the panel.
        if (!window.location.href.startsWith("https://screeps.com/a/#!/market")){
            return;
        }

        if (!document.getElementById('sc-my-resources')){
            var svg = module.exports.getLoadingSVG();

            var bodyElement =
            $(`<div id="sc-my-resources" style="padding:15px 20px;width:100%;box-sizing:border-box;">
                <div style="font-size: 15px;margin-bottom:8px;">My resources:
                    <select id="sc-dropdown" style="border-color: transparent;background: #444;color: #ccc;margin-left:8px;">
                      <option value="None">None</option>
                      <option value="Storage & Terminal" selected>Storage & Terminal</option>
                      <option value="Storage">Storage</option>
                      <option value="Terminal">Terminal</option>
                    </select>
                    <select id="sc-set-dropdown" style="border-color: transparent;background: #444;color: #ccc;margin-left:8px;">
                      <option value="minerals" selected>Minerals</option>
                      <option value="commodities">Commodities</option>
                    </select>
                    <select id="sc-shard-dropdown" style="border-color: transparent;background: #444;color: #ccc;margin-left:8px;"></select>
                </div>
                ${svg}
                <div id="sc-resource-grid"></div>
            </div>`);

            var savedDrop = localStorage.getItem('scMarketDropdown');
            if (savedDrop){
                var dropdownElement = bodyElement.find('#sc-dropdown');
                dropdownElement.val(savedDrop);

                if (savedDrop == "None"){
                    bodyElement.find('#sc-resource-grid').hide();
                }
            }

            var shardDropdown = bodyElement.find('#sc-shard-dropdown');
            var ownedShards = module.exports.getOwnedShards();
            for (var s = 0; s < ownedShards.length; s++){
                shardDropdown.append($('<option></option>').val(ownedShards[s]).text(ownedShards[s]));
            }
            shardDropdown.val(module.exports.getSelectedShard());

            var grid = bodyElement.find('#sc-resource-grid');

            grid.append(module.exports.buildGrid('minerals', [
                {title: 'Base',       resources: module.exports.base},
                {title: 'Compressed', resources: module.exports.compressed},
                {title: 'Tier 1',     resources: module.exports.tier1},
                {title: 'Tier 2',     resources: module.exports.tier2},
                {title: 'Tier 3',     resources: module.exports.tier3}
            ]));

            grid.append(module.exports.buildGrid('commodities', [
                {title: 'Raw',     resources: module.exports.commodityRaw},
                {title: 'Basic',   resources: module.exports.commodityBasic},
                {title: 'Level 1', resources: module.exports.commodityLvl1},
                {title: 'Level 2', resources: module.exports.commodityLvl2},
                {title: 'Level 3', resources: module.exports.commodityLvl3},
                {title: 'Level 4', resources: module.exports.commodityLvl4},
                {title: 'Level 5', resources: module.exports.commodityLvl5}
            ]));

            var savedSet = localStorage.getItem('scMarketResourceSet') === 'commodities' ? 'commodities' : 'minerals';
            bodyElement.find('#sc-set-dropdown').val(savedSet);
            module.exports.showSet(grid, savedSet);

            // app-market itself is the scroll container (its CSS sets
            // height: calc(100vh - 42px) with overflow-y: auto and lays its
            // children out as a flex column), so prepending the panel as its
            // first child keeps a single scrollbar shared with the orders.
            // Inserting it as a sibling above app-market instead pushes the
            // fixed-height app down and adds a second, page-level scrollbar.
            $('app-market').prepend(bodyElement);

            // The app2 router recreates app-market on in-app navigation,
            // which silently drops the panel — re-insert it when that happens.
            if (!module.exports.remountObserver){
                module.exports.remountObserver = new MutationObserver(function(){
                    if (!document.getElementById('sc-my-resources') &&
                        document.getElementsByTagName('app-market').length > 0 &&
                        window.location.href.startsWith("https://screeps.com/a/#!/market")){
                        module.exports.update();
                    }
                });
                module.exports.remountObserver.observe(document.body, {childList: true, subtree: true});
            }

            module.exports.listenToConsole();

            // Namespaced so tearing down doesn't unbind other modules'
            // hashchange handlers. This app uses pushState-based routing, so
            // this native event never actually fires for in-app navigation
            // (verified empirically) — it's kept only in case that ever
            // changes; teardown otherwise only happens via the remount
            // observer failing to find the panel.
            $(window).off('hashchange.scMarketResources').on('hashchange.scMarketResources', function(e){
                var inMarketPage = window.location.href.startsWith('https://screeps.com/a/#!/market');

                if (!inMarketPage){
                    module.exports.teardown();
                }
            });

            $('body').off('change.scMarketResources', '#sc-dropdown').on('change.scMarketResources', '#sc-dropdown', function () {
                if (this.value == "None"){
                    $('#sc-resource-grid').hide();
                }else{
                    $('#sc-resource-grid').show();
                    module.exports.fetchResources();
                }
                localStorage.setItem('scMarketDropdown', this.value);
            });

            // Both sets are filled from the same fetch, so switching only
            // toggles visibility.
            $('body').off('change.scMarketResources', '#sc-set-dropdown').on('change.scMarketResources', '#sc-set-dropdown', function () {
                module.exports.showSet($('#sc-resource-grid'), this.value);
                localStorage.setItem('scMarketResourceSet', this.value);
            });

            $('body').off('change.scMarketResources', '#sc-shard-dropdown').on('change.scMarketResources', '#sc-shard-dropdown', function () {
                localStorage.setItem('scMarketShard', this.value);
                if (localStorage.getItem('scMarketDropdown') !== "None"){
                    module.exports.fetchResources();
                }
            });

            // Tiles link to the shard whose amounts are shown; resolved at click
            // time because the shard dropdown can change after the tiles are built.
            $('body').off('mousedown.scMarketResources', '#sc-my-resources a.market-resource')
                     .on('mousedown.scMarketResources', '#sc-my-resources a.market-resource', function(){
                var shard = module.exports.getSelectedShard();
                if (shard){
                    this.href = `https://screeps.com/a/#!/market/all/${shard}/${this.dataset.resource}`;
                }
            });

            // Amounts are intentionally NOT auto-refetched when the market's
            // own shard select changes. That was tried (detecting the
            // change via a capture-phase listener on mat-option, since a
            // bubble-phase one never sees it — Material's own click handler
            // stops propagation) but proved unreliable in testing: the
            // in-game console round-trip this relies on can hang
            // indefinitely for a shard the user owns no rooms on, and a
            // subsequent fetch for a *working* shard can then hang too. An
            // endless spinner is worse than the amounts staying on the
            // previous shard; #sc-shard-dropdown picks the shard explicitly.
        }

    });
}

module.exports.teardown = function(){
    // Leaving the market doesn't remove the panel by itself (and the
    // background only sends update events on market URLs), so it has to be
    // torn down explicitly. update() rebuilds everything on re-entry.
    if (module.exports.remountObserver){
        module.exports.remountObserver.disconnect();
        module.exports.remountObserver = undefined;
    }

    $(window).off('hashchange.scMarketResources');
    $('body').off('mousedown.scMarketResources', '#sc-my-resources a.market-resource');
    $('body').off('change.scMarketResources', '#sc-set-dropdown');
    $('body').off('change.scMarketResources', '#sc-dropdown');
    $('body').off('change.scMarketResources', '#sc-shard-dropdown');
    module.exports.closeSocket();
    $('#sc-my-resources').remove();
}

module.exports.buildGrid = function(setName, columns){
    var grid = $(`<div class="sc-resource-set" data-set="${setName}" style="display:grid;grid-template-columns:repeat(${columns.length}, 1fr);gap:0 12px;align-items:start;"></div>`);

    for (let c = 0; c < columns.length; c++){
        var col = $(`<div><div style="color: #999;">${columns[c].title}: </div></div>`);

        for (let i = 0; i < columns[c].resources.length; i++){
            col.append(module.exports.getTabElement(columns[c].resources[i]));
        }

        grid.append(col);
    }

    return grid;
}

module.exports.showSet = function(container, setName){
    container.find('.sc-resource-set').each(function(){
        this.style.display = this.dataset.set === setName ? 'grid' : 'none';
    });
}

module.exports.getMarketShard = function(){
    // On a shard-specific market page (…/market/all/shardN/resource) the URL
    // is authoritative.
    var urlShard = module.getCurrentShard();
    if (urlShard){
        return urlShard;
    }

    // On the shardless overview (…/market/all) the shard only lives in the
    // game's own mat-select above the resource grid. Its native resource
    // cards already carry it in their href and re-render live when the user
    // changes shard, so read it from there instead of the select's internals.
    // Our own panel is prepended to app-market (see update()), so it comes
    // first in DOM order and must be excluded or it would match itself.
    var nativeCard = $('app-market a[href*="/market/all/shard"]').not('.market-resource').first();
    if (nativeCard.length){
        var match = nativeCard.attr('href').match(/\/market\/all\/(shard[^\/]+)\//);
        if (match){
            return match[1];
        }
    }

    // Fallback for the brief window before the native cards have rendered:
    // read the select's displayed text directly.
    var selectText = $('app-market mat-select .mat-select-value-text').first().text().trim();
    if (/^shard/.test(selectText)){
        return selectText;
    }

    // Last resort (e.g. #!/market/history): first shard the user owns rooms on.
    if (module.exports.shards){
        for (var shardName in module.exports.shards){
            if (module.exports.shards[shardName] && module.exports.shards[shardName].length){
                return shardName;
            }
        }
    }

    return "";
}

module.exports.getOwnedShards = function(){
    var owned = [];
    for (var shardName in module.exports.shards){
        if (module.exports.shards[shardName] && module.exports.shards[shardName].length){
            owned.push(shardName);
        }
    }
    return owned;
}

// Only shards with owned rooms are selectable: a console command sent to a shard
// without rooms can hang, and a later fetch for an owned shard can then hang too.
module.exports.getSelectedShard = function(){
    var owned = module.exports.getOwnedShards();
    var candidates = [
        $('#sc-shard-dropdown').val(),
        localStorage.getItem('scMarketShard'),
        module.exports.getMarketShard()
    ];

    for (var i = 0; i < candidates.length; i++){
        if (candidates[i] && owned.indexOf(candidates[i]) > -1){
            return candidates[i];
        }
    }

    return owned[0] || "";
}

module.exports.getTabElement = function(resource){
    var shard = module.exports.getSelectedShard();

    var tabElementText = `<a id="sc-${resource}" data-resource="${resource}" class="market-resource" href="https://screeps.com/a/#!/market/all/${shard}/${resource}" style="background: #333;padding: 8px 10px;margin-top: 3px;display: flex;justify-content: space-between;font-size: 14px;cursor: pointer;text-decoration: none;color: #eee;" onmouseover="this.style.backgroundColor='#444'" onmouseout="this.style.backgroundColor='#333'">
        <div class="resource-name">
        <img src="https://s3.amazonaws.com/static.screeps.com/upload/mineral-icons/${resource}.png" style="margin-right: 3px;">
        </div>
        <div id="sc-val-${resource}" style="margin-bottom:-6px">
            <svg class="uil-ellipsis" height="20px" preserveaspectratio="xMidYMid" viewbox="0 0 100 100" width="20px" xmlns="http://www.w3.org/2000/svg">
              <use xlink:href="#sc-svg-loading">
            </svg>
        </div>
        </a>`

    return $(tabElementText);
}

module.exports.setRoomDropdown = function(rooms){
    var roomInputField = $('.orders-table__target-room.ng-scope > md-input-container > input');
    console.log("trying to set rooms");

    if (roomInputField.length > 0){
        if (!roomInputField.attr('list')){
            roomInputField.attr('list', 'sc-roomList');
            roomInputField.attr('autocomplete', 'off');
            var roomString = "";

            for(let i in rooms){
                var roomName = rooms[i];

                roomString += `<option label='${roomName}' value='${roomName}'>`
            }

            $('#sc-roomList').remove();
            roomInputField.after($(`<datalist id='sc-roomList'>${roomString}</datalist>`))
        }
    }
}

module.exports.updateResourceAmount = function(){
    if (window.SCMarket){
        var flag = localStorage.getItem('scMarketDropdown');
        var sum = {}
        console.log(sum);

        $('div[id^="sc-val-"]').html("0");

        for(let roomName in window.SCMarket){
            let room = window.SCMarket[roomName];

            if (flag == "Storage & Terminal" || flag == "Storage"){
                for (let mineral in room.storage){
                    if (!sum[mineral]){
                        sum[mineral] = 0;
                    }

                    if (room.storage[mineral]){
                        sum[mineral] += room.storage[mineral]
                    }
                }
            }

            if (flag == "Storage & Terminal" || flag == "Terminal"){
                for (let mineral in room.terminal){
                    if (!sum[mineral]){
                        sum[mineral] = 0;
                    }

                    if (room.terminal[mineral]){
                        sum[mineral] += room.terminal[mineral]
                    }
                }
            }
        }

        for(let mineral in sum){
            if (sum[mineral] > 0){
                var l10nEN = new Intl.NumberFormat("en-US");
                var amount = l10nEN.format(sum[mineral]);
                $(`#sc-val-${mineral}`).text(amount);
            }
        }

        module.exports.setRoomDropdown(Object.keys(window.SCMarket));
    }
}

module.exports.fetchResources = function(){
    var command = 'console.log("<script>window.SCMarket="+(function(){var a={};for(var b in Game.rooms){var c=Game.rooms[b];c&&c.controller&&c.controller.my&&c.controller.level>=4&&(a[b]={},a[b].storage=c.storage?c.storage.store:{},a[b].terminal=c.terminal?c.terminal.store:{})}return JSON.stringify(a)})()+"</script>");console.log("Module fetched storages & terminals.");'
    
    $('div[id^="sc-val-"]').html(`<svg class="uil-ellipsis" height="20px" preserveaspectratio="xMidYMid" viewbox="0 0 100 100" width="20px" xmlns="http://www.w3.org/2000/svg">
          <use xlink:href="#sc-svg-loading">
        </svg>`);

    module.sendConsoleCommand(command, undefined, module.exports.getSelectedShard() || undefined);
}

module.exports.listenToConsole = function(){
    module.getUserId(function(userid){
        module.exports.closeSocket();

        var auth = JSON.parse(localStorage.getItem('auth'));
        var host = "wss://screeps.com/socket/websocket"

        module.exports.socket = new WebSocket(host);

        module.exports.socket.onopen = function(){
            module.exports.socket.send("auth " + auth);
        }

    module.exports.socket.onmessage = function(msg){
        if (msg.data.indexOf("auth ok") > -1){
            console.log("sending subscribe to console");

            var subscribe = "subscribe user:" + userid +"/console";
            module.exports.socket.send(subscribe);
        }
        else if (msg.data.indexOf("SCMarket") > -1){
            var data = JSON.parse(msg.data);
            var logArray = data[1].messages.log;
            logArray.forEach(function(log){
                if (log.indexOf("SCMarket") > -1){
                    // The server HTML-escapes console output (&lt;script&gt;,
                    // &quot;), so decode entities via a textarea (parses as
                    // plain text, nothing executes) and extract the JSON.
                    var textarea = document.createElement('textarea');
                    textarea.innerHTML = log;
                    var match = textarea.value.match(/window\.SCMarket=(\{.*\})/);

                    if (match){
                        try {
                            window.SCMarket = JSON.parse(match[1]);
                            module.exports.updateResourceAmount();
                        } catch (e){
                            console.error("[Screeps-SC] market.my.resources: failed to parse SCMarket payload", e);
                        }
                    }
                }
            });
        }
        else if (msg.data.indexOf("/console") > -1){
            if (this.recievedConsole === undefined){
                var savedDrop = localStorage.getItem('scMarketDropdown');
                if (savedDrop !== "None"){
                    module.exports.fetchResources();
                }

                this.recievedConsole = true;
            }
        }

        //console.log(msg);
        }
    });
}

module.exports.closeSocket = function(){
    if (module.exports.socket){
        console.log("closing socket for market")
        module.exports.socket.close();
    }
}

module.exports.getLoadingSVG = function(){
    return `<svg xmlns="http://www.w3.org/2000/svg" style="display: none;">
        <symbol id="sc-svg-loading" viewbox="0 0 100 100" width="20px" height="20px" preserveaspectratio="xMidYMid" class="uil-ellipsis">
            <circle cx="84" cy="50" fill="#fff" r="2.10574" transform="rotate(0 50 50)">
                <animate attributename="r" begin="0s;anir14.end" dur="0.1875s" fill="freeze" from="0" id="anir11" to="8"></animate>
                <animate attributename="r" begin="anir11.end" dur="0.9375s" fill="freeze" from="8" id="anir12" to="8"></animate>
                <animate attributename="r" begin="anir12.end" dur="0.1875s" fill="freeze" from="8" id="anir13" to="0"></animate>
                <animate attributename="r" begin="anir13.end" dur="0.1875s" fill="freeze" from="0" id="anir14" to="0"></animate>
                <animate attributename="cx" begin="0s;anix18.end" dur="0.1875s" fill="freeze" from="16" id="anix11" to="16"></animate>
                <animate attributename="cx" begin="anix11.end" dur="0.1875s" fill="freeze" from="16" id="anix12" to="16"></animate>
                <animate attributename="cx" begin="anix12.end" dur="0.1875s" fill="freeze" from="16" id="anix13" to="50"></animate>
                <animate attributename="cx" begin="anix13.end" dur="0.1875s" fill="freeze" from="50" id="anix14" to="50"></animate>
                <animate attributename="cx" begin="anix14.end" dur="0.1875s" fill="freeze" from="50" id="anix8" to="84"></animate>
                <animate attributename="cx" begin="anix8.end" dur="0.1875s" fill="freeze" from="84" id="anix16" to="84"></animate>
                <animate attributename="cx" begin="anix16.end" dur="0.1875s" fill="freeze" from="84" id="anix17" to="84"></animate>
                <animate attributename="cx" begin="anix17.end" dur="0.1875s" fill="freeze" from="84" id="anix18" to="16"></animate>
            </circle>
            <circle cx="16" cy="50" fill="#cccccc" r="5.89426" transform="rotate(0 50 50)">
                <animate attributename="r" begin="0s;anir25.end" dur="0.75s" fill="freeze" from="8" id="anir21" to="8"></animate>
                <animate attributename="r" begin="anir21.end" dur="0.1875s" fill="freeze" from="8" id="anir22" to="0"></animate>
                <animate attributename="r" begin="anir22.end" dur="0.1875s" fill="freeze" from="0" id="anir23" to="0"></animate>
                <animate attributename="r" begin="anir23.end" dur="0.1875s" fill="freeze" from="0" id="anir24" to="8"></animate>
                <animate attributename="r" begin="anir24.end" dur="0.1875s" fill="freeze" from="8" id="anir25" to="8"></animate>
                <animate attributename="cx" begin="0s;anix28.end" dur="0.1875s" fill="freeze" from="16" id="anix21" to="50"></animate>
                <animate attributename="cx" begin="anix21.end" dur="0.1875s" fill="freeze" from="50" id="anix22" to="50"></animate>
                <animate attributename="cx" begin="anix22.end" dur="0.1875s" fill="freeze" from="50" id="anix23" to="84"></animate>
                <animate attributename="cx" begin="anix23.end" dur="0.1875s" fill="freeze" from="84" id="anix24" to="84"></animate>
                <animate attributename="cx" begin="anix24.end" dur="0.1875s" fill="freeze" from="84" id="anix25" to="84"></animate>
                <animate attributename="cx" begin="anix25.end" dur="0.1875s" fill="freeze" from="84" id="anix26" to="16"></animate>
                <animate attributename="cx" begin="anix26.end" dur="0.1875s" fill="freeze" from="16" id="anix27" to="16"></animate>
                <animate attributename="cx" begin="anix27.end" dur="0.1875s" fill="freeze" from="16" id="anix28" to="16"></animate>
            </circle>
            <circle cx="41.0506" cy="50" fill="#fff" r="8" transform="rotate(0 50 50)">
                <animate attributename="r" begin="0s;anir35.end" dur="0.375s" fill="freeze" from="8" id="anir31" to="8"></animate>
                <animate attributename="r" begin="anir31.end" dur="0.1875s" fill="freeze" from="8" id="anir32" to="0"></animate>
                <animate attributename="r" begin="anir32.end" dur="0.1875s" fill="freeze" from="0" id="anir33" to="0"></animate>
                <animate attributename="r" begin="anir33.end" dur="0.1875s" fill="freeze" from="0" id="anir34" to="8"></animate>
                <animate attributename="r" begin="anir34.end" dur="0.5625s" fill="freeze" from="8" id="anir35" to="8"></animate>
                <animate attributename="cx" begin="0s;anix38.end" dur="0.1875s" fill="freeze" from="50" id="anix31" to="84"></animate>
                <animate attributename="cx" begin="anix31.end" dur="0.1875s" fill="freeze" from="84" id="anix32" to="84"></animate>
                <animate attributename="cx" begin="anix32.end" dur="0.1875s" fill="freeze" from="84" id="anix33" to="84"></animate>
                <animate attributename="cx" begin="anix33.end" dur="0.1875s" fill="freeze" from="84" id="anix34" to="16"></animate>
                <animate attributename="cx" begin="anix34.end" dur="0.1875s" fill="freeze" from="16" id="anix35" to="16"></animate>
                <animate attributename="cx" begin="anix35.end" dur="0.1875s" fill="freeze" from="16" id="anix36" to="16"></animate>
                <animate attributename="cx" begin="anix36.end" dur="0.1875s" fill="freeze" from="16" id="anix37" to="50"></animate>
                <animate attributename="cx" begin="anix37.end" dur="0.1875s" fill="freeze" from="50" id="anix38" to="50"></animate>
            </circle>
            <circle cx="75.0506" cy="50" fill="#cccccc" r="8" transform="rotate(0 50 50)">
                <animate attributename="r" begin="0s;anir44.end" dur="0.1875s" fill="freeze" from="8" id="anir41" to="0"></animate>
                <animate attributename="r" begin="anir41.end" dur="0.1875s" fill="freeze" from="0" id="anir42" to="0"></animate>
                <animate attributename="r" begin="anir42.end" dur="0.1875s" fill="freeze" from="0" id="anir43" to="8"></animate>
                <animate attributename="r" begin="anir43.end" dur="0.9375s" fill="freeze" from="8" id="anir44" to="8"></animate>
                <animate attributename="cx" begin="0s;anix48.end" dur="0.1875s" fill="freeze" from="84" id="anix41" to="84"></animate>
                <animate attributename="cx" begin="anix41.end" dur="0.1875s" fill="freeze" from="84" id="anix42" to="16"></animate>
                <animate attributename="cx" begin="anix42.end" dur="0.1875s" fill="freeze" from="16" id="anix43" to="16"></animate>
                <animate attributename="cx" begin="anix43.end" dur="0.1875s" fill="freeze" from="16" id="anix44" to="16"></animate>
                <animate attributename="cx" begin="anix44.end" dur="0.1875s" fill="freeze" from="16" id="anix45" to="50"></animate>
                <animate attributename="cx" begin="anix45.end" dur="0.1875s" fill="freeze" from="50" id="anix46" to="50"></animate>
                <animate attributename="cx" begin="anix46.end" dur="0.1875s" fill="freeze" from="50" id="anix47" to="84"></animate>
                <animate attributename="cx" begin="anix47.end" dur="0.1875s" fill="freeze" from="84" id="anix48" to="84"></animate>
            </circle>
        </symbol>
    </svg>`;
}