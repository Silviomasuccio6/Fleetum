import {useState, type KeyboardEvent, type MouseEvent} from "react";
import {corsaImages} from "../corsa-styles";
import {views, type View, type Mark} from "./model";

type Shape = {width:number; top:number; hood:number; tail:number; roof:number; cargo?:boolean; box?:boolean; open?:boolean};
const shapes:Record<string,Shape> = {
  citycar:{width:99,top:21,hood:206,tail:35,roof:74},
  utilitaria:{width:105,top:24,hood:205,tail:35,roof:67},
  berlina:{width:112,top:29,hood:193,tail:58,roof:59},
  station:{width:110,top:26,hood:192,tail:29,roof:60},
  suv:{width:112,top:15,hood:199,tail:36,roof:73},
  crossover:{width:112,top:19,hood:196,tail:43,roof:70},
  coupe:{width:118,top:33,hood:181,tail:63,roof:53},
  cabriolet:{width:117,top:33,hood:181,tail:60,roof:53,open:true},
  monovolume:{width:109,top:13,hood:218,tail:31,roof:72},
  furgone:{width:102,top:6,hood:220,tail:21,roof:68,cargo:true},
  minibus:{width:106,top:7,hood:224,tail:22,roof:65,box:true},
  pickup:{width:111,top:15,hood:198,tail:124,roof:61,box:true}
};
const glass = "#c9dbea", body = "#edf2f7", line = "#354e6a", steel = "#9db1c7";

function Roof({styleId, shape}:{styleId:string;shape:Shape}) {
  const {hood:h,tail:t,roof:r,open,cargo,box}=shape;
  const bed = styleId === "pickup";
  const a = 55-r/2;
  const frontGlass = h-29;
  const rearGlass = t+(cargo||box?7:19);
  const corners = box || cargo ? 6 : 16;
  return <svg viewBox="0 0 270 110" fill="none" stroke={line} strokeWidth="1.5" strokeLinejoin="round" aria-hidden="true">
    <g fill={steel}>
      {[38,191].map(x=><g key={x}>
        <rect x={x} y={a-2} width="37" height={r+4} rx="4"/>
      </g>)}
    </g>
    <path d={`M${corners+13} ${a} H209 Q257 ${a} 257 48 V62 Q257 ${110-a} 209 ${110-a} H${corners+13} Q13 ${110-a} 13 ${110-a-corners} V${a+corners} Q13 ${a} ${corners+13} ${a}Z`} fill={body}/>
    {[1,-1].map(k=><g key={k} transform={k<0?"translate(0 110) scale(1 -1)":undefined}>
      <path d={`M${t+5} ${a+4} H${h-5} L${frontGlass} ${a+12} H${rearGlass}Z`} fill={cargo?body:glass}/>
      <path d={`M${h-9} ${a+4} l-13 -2 l-4 -9 q12 -2 17 11Z`} fill={body}/>
      <path d={`M${h+8} ${a+7} Q240 ${a+7} 249 38`} stroke={steel}/>
      <path d={`M${(t+h)/2} ${a+4} v8`}/>
      <path d={`M17 ${a+22} v-10 q1 -7 8 -8`} stroke={line} strokeWidth="3"/>
      <path d={`M232 ${a+5} Q249 ${a+8} 252 42 L243 39Z`} fill="white"/>
    </g>)}
    <path d={`M${frontGlass} ${a+12} L${h} ${a+5} Q${h+13} 55 ${h} ${105-a} L${frontGlass} ${98-a} Q${frontGlass+6} 55 ${frontGlass} ${a+12}Z`} fill={glass}/>
    {!cargo&&!bed&&<path d={`M${t} ${a+6} L${rearGlass} ${a+12} V${98-a} L${t} ${104-a} Q${t-4} 55 ${t} ${a+6}Z`} fill={glass}/>}
    {cargo&&[37,46,55,64,73].map(y=><path key={y} d={`M36 ${y} H142`} stroke={steel}/>)}
    {bed&&<g><rect x="21" y={a+6} width="94" height={r-12} rx="3" fill={glass}/>{[40,50,60,70].map(y=><path key={y} d={`M27 ${y} H110`} stroke={steel}/>)}</g>}
    {open&&<g><rect x={rearGlass} y={a+12} width={frontGlass-rearGlass} height={r-24} fill={steel}/>
      {[43,58].map(y=><rect key={y} x="110" y={y} width="25" height="10" rx="3" fill={body}/>)}
    </g>}
    <path d="M253 45 V65" strokeWidth="3"/>
  </svg>;
}

function End({shape,rear}:{shape:Shape;rear:boolean}) {
  const {top:t,width:w,box,cargo}=shape;
  const l = 80-w/2;
  const b = cargo||box ? l+5:l+17;
  const g = 51;
  return <svg viewBox="0 0 160 110" fill="none" stroke={line} strokeWidth="1.6" strokeLinejoin="round" aria-hidden="true">
    <g fill={line}>
      <rect x={l+2} y="76" width="17" height="24" rx="4"/>
      <rect x={141-l} y="76" width="17" height="24" rx="4"/>
    </g>
    <path d={`M${l} 83 V64 Q${l} 56 ${l+4} 51 L${b} ${t+7} Q${b+1} ${t} ${b+13} ${t} H${147-b} Q${158-b} ${t} ${160-b} ${t+7} L${156-l} 51 Q${160-l} 55 ${160-l} 64 V83 Q${160-l} 89 ${151-l} 89 H${l+9} Q${l} 89 ${l} 83Z`} fill={body}/>
    {!(cargo && rear)&&<path d={`M${l+10} ${g} L${b+4} ${t+7} Q80 ${t+3} ${156-b} ${t+7} L${150-l} ${g}Z`} fill={glass}/>}
    <path d={`M${l+6} ${g+2} H${154-l} M${l+1} 78 H${159-l}`} stroke={steel}/>
    {!rear&&<g>
      <path d="M58 62 H102 L96 72 H64Z" fill={steel}/>
      <path d="M62 65 H98 M64 68 H96 M56 83 H104"/>
    </g>}
    {rear&&<g>
      <path d={`M${l+17} 55 V75 H${143-l} V55 M73 60 H87`}/>
      {(cargo ||box)&&<path d={`M80 ${t} V74`}/>}
    </g>}
    {[1,-1].map(k=><g key={k} transform={k<0?"translate(160 0) scale(-1 1)":undefined}>
      <path d={`M${l+5} 50 H${l-4} Q${l-13} 49 ${l-12} 42 Q${l+4} 38 ${l+5} 50Z`} fill={body}/>
      <path d={rear ? `M${l+4} 56 H${l+22} L${l+17} 66 H${l+4}Z` : `M${l+4} 58 L55 62 L58 69 L${l+5} 66Z`} fill={rear ? steel:"white"}/>
      <path d={`M${l+4} 82 h14`} strokeWidth="3"/>
    </g>)}
    <rect x="66" y={rear ? 66:74} width="28" height="7" rx="1" fill="white"/>
  </svg>;
}

function Drawing({styleId,view}:{styleId:string; view:View}) {
  const shape=shapes[styleId] ?? shapes.suv;
  if (view==="left"||view==="right") {
    return <img alt="" draggable={false} src={corsaImages[styleId]} style={view==="left" ? {transform:"scaleX(-1)"}:undefined}/>;
  }
  return view==="roof" ? <Roof shape={shape} styleId={styleId}/> : <End shape={shape} rear={view==="rear"}/>;
}

type MapProps = {
  styleId:string; marks:Mark[]; selected?:number;
  onPoint?:(view:View,x:number,y:number)=>void;
  onSelect?:(mark:Mark)=>void;
};

function MapCell({view,styleId,marks,selected,onPoint,onSelect}:MapProps & {view:View}) {
  const [cursor,setCursor]=useState<{x:number;y:number}|null>(null);
  const localMarks=marks.filter(m=>m.view===view);
  const label=views[view];
  const click=(event:MouseEvent<HTMLButtonElement>)=>{
    const rect=event.currentTarget.getBoundingClientRect();
    const x=event.detail ? (event.clientX-rect.left)*100/rect.width : cursor?.x??50;
    const y=event.detail ? (event.clientY-rect.top)*100/rect.height : cursor?.y??50;
    const clamp=(n:number)=>Math.round(Math.max(0,Math.min(100,n))*100)/100;
    onPoint?.(view,clamp(x),clamp(y));
    setCursor(null);
  };
  const key=(event:KeyboardEvent<HTMLButtonElement>)=>{
    const dx = event.key==="ArrowLeft" ? -1 : event.key==="ArrowRight" ? 1:0;
    const dy = event.key==="ArrowUp" ? -1 : event.key==="ArrowDown" ? 1:0;
    if (!dx&&!dy) return;
    event.preventDefault();
    const shift=(n:number)=>Math.min(98,Math.max(2,n));
    setCursor({x:shift((cursor?.x??50)+dx*3),y:shift((cursor?.y??50)+dy*3)});
  };
  return <div className={"crs-cell crs-"+view}>
    <div className="crs-caption">{label}</div>
    <div className="crs-figure">
      <Drawing styleId={styleId} view={view}/>
      {onPoint&&<button type="button" className="crs-target" aria-label={label+". Usa le frecce e Invio per indicare un punto"}
        onClick={click} onKeyDown={key} onBlur={()=>setCursor(null)}>
        {cursor&&<span className="crs-cross" style={{left:cursor.x+"%",top:cursor.y+"%"}}>+</span>}
      </button>}
      {localMarks.map(m=>{
        const position={left:m.x+"%",top:m.y+"%"};
        const name="crs-pin crs-"+m.phase+(m.id===selected?" crs-select":"");
        return onSelect ? <button key={m.id} type="button" className={name} style={position} onClick={()=>onSelect(m)}
          aria-label={`Rilievo ${m.id}, ${m.kind}, ${label}`}>{m.id}</button>
          : <span key={m.id} className={name} style={position}>{m.id}</span>;
      })}
    </div>
  </div>;
}

export function Views(props: MapProps) {
  return <div className="crs-diagram">{(Object.keys(views) as View[]).map(view=><MapCell key={view} view={view} {...props}/>)}</div>;
}
