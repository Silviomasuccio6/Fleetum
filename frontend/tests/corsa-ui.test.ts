import test from "node:test";
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";

// Vite exposes each illustration as a URL. Node only needs a stand-in for that URL.
const assets=registerHooks({load(url,context,next) {
  if(url.includes("/assets/corsa/") && url.endsWith(".png")) {
    return {format:"module",shortCircuit:true,source:'export default "vehicle.png"'};
  }
  return next(url,context);
}});
const {CorsaVehiclePanel}=await import("../src/presentation/components/contracts/corsa-vehicle-panel");
const {Views}=await import("../src/presentation/components/contracts/corsa-report/views");
const {corsaStyles}=await import("../src/presentation/components/contracts/corsa-styles");
const printing=await import("../src/presentation/components/contracts/corsa-report/print");
assets.deregister();

test("the automatic option remains selected without vehicle metadata until the operator clears it",()=>{
  const html=(styleId:string)=>renderToStaticMarkup(createElement(CorsaVehiclePanel,{
    bookingId:"qa",styleId,disabled:false,canManage:false,onChange:()=>{}
  }));
  assert.match(html("auto-v1"),/<option [^>]*value="auto-v1"[^>]*selected=""/);
  assert.match(html("none"),/<option [^>]*value="none"[^>]*selected=""/);
  assert.doesNotMatch(html("none"),/value="auto-v1"/);
});

test("front and rear roof and shoulder curves are mirrored for every body style",()=>{
  for (const styleId of Object.keys(corsaStyles)) {
    const html=renderToStaticMarkup(createElement(Views,{styleId,marks:[]}));
    const outlines=[...html.matchAll(/<path d="M([^"]+?) 83 V64 (Q[^"]+?)Z"/g)];
    assert.equal(outlines.length,2,styleId);
    for(const outline of outlines) {
      const points=[...outline[2].matchAll(/Q([\d.]+) ([\d.]+)/g)]
        .map(([,x,y])=>({x:Number(x),y:Number(y)}));
      assert.equal(points.length,6,styleId);
      const [leftShoulder,leftRoof,rightRoof,rightShoulder,rightBase,leftBase]=points;
      for(const [left,right] of [[leftShoulder,rightShoulder],[leftRoof,rightRoof],[leftBase,rightBase]]) {
        assert.equal(left.x+right.x,160,styleId);
        assert.equal(left.y,right.y,styleId);
      }
    }
  }
});

function preview() {
  const parent=Object.assign(new EventTarget(),{document:{hasFocus:()=>true}});
  const media=Object.assign(new EventTarget(),{matches:true});
  const target=Object.assign(new EventTarget(),{
    parent,matchMedia:()=>media,focus:()=>{},print:()=>{}
  });
  return {target,parent,media};
}

test("the print frame survives a long preview and closes once after print or cancellation",t=>{
  t.mock.timers.enable({apis:["setTimeout"]});
  const {target}=preview();
  let closed=0;
  printing.printPreparedFrame(target,()=>{closed++});
  t.mock.timers.tick(180000);
  assert.equal(closed,0);
  target.dispatchEvent(new Event("afterprint"));
  target.dispatchEvent(new Event("pagehide"));
  t.mock.timers.tick(1500);
  assert.equal(closed,1);
});

test("missing print events release the frame on return to the application, never during preview",t=>{
  t.mock.timers.enable({apis:["setTimeout"]});
  const {target,parent,media}=preview();
  let closed=0;
  printing.printPreparedFrame(target,()=>{closed++});
  parent.dispatchEvent(new Event("pointerdown"));
  t.mock.timers.tick(180000);
  assert.equal(closed,0);
  media.matches=false;
  parent.dispatchEvent(new Event("keydown"));
  t.mock.timers.tick(1500);
  assert.equal(closed,1);
});

test("print errors keep the browser cause, detach listeners and avoid blaming the illustration",t=>{
  t.mock.timers.enable({apis:["setTimeout"]});
  const {target,parent,media}=preview();
  const cause=new Error("test-only failure");
  target.print=()=>{throw cause};
  let closed=0;
  assert.throws(()=>printing.printPreparedFrame(target,()=>{closed++}), (error:Error)=>{
    assert.equal(error.cause,cause);
    assert.match(error.message,/stampa/i);
    assert.doesNotMatch(error.message,/sagoma|test-only/);
    return true;
  });
  media.matches=false;
  parent.dispatchEvent(new Event("keydown"));
  t.mock.timers.tick(1500);
  assert.equal(closed,1);
});
