import {readFileSync} from "node:fs";
import {parseArgs} from "node:util";

const directions = {
  front:"正面", "front-right":"正面转向画面右45度", right:"右向侧视",
  "back-right":"背面转向画面右45度", back:"背面",
  "back-left":"背面转向画面左45度", left:"左向侧视", "front-left":"正面转向画面左45度",
};
const actions = {
  idle:["站稳", "吸气抬肩"],
  walk:["左脚着地", "右脚经过", "右脚着地", "左脚经过"],
  "staff-cast":["起手","蓄","送杖","释放","回收","收势"],
  "staff-hit":["持杖戒备", "胸前受击后仰，杖尖弹起", "屈膝缓冲，杖尖下沉", "重新站稳"],
};
const castPoses = ["屈肘拳在腰前，杖斜上","屈膝后坐收拳至胸，杖近直立",
  "跨步前倾半展肘瞄准","前扑伸直右臂，杖水平指向角色前方，左手后展",
  "顺势压肩沉杖","直身回弯肘，杖斜上"];

function select(value, choices) {
  const keys = value === undefined ? Object.keys(choices) : value.split(",");
  if (new Set(keys).size !== keys.length || keys.some(k => !Object.hasOwn(choices,k)))
    throw new Error(`无效或重复选项 ${value}，可选：${Object.keys(choices)}`);
  return keys;
}

export function fixedOrders(args, text) {
  const options = Object.fromEntries(["character","skin","batch","groups","directions"]
    .map(key => [key,{type:"string"}]));
  const {values:v} = parseArgs({args, options});
  const json = file => JSON.parse(readFileSync(new URL(file,import.meta.url),"utf8"));
  const catalog = json("skins.json");
  if (!Object.hasOwn(catalog,v.character) || !v.skin || !v.batch?.match(/^[\w-]+$/))
    throw new Error("需要 --character hero-18 --skin base,rain --batch ID");
  const hero = json(`${v.character}.json`);
  const skins = catalog[v.character];
  const groups = select(v.groups,{...actions,dialogue:true,"key-art":true});
  const views = select(v.directions,directions);
  return select(v.skin,skins).flatMap(skin => {
    const {revision,look,references} = skins[skin];
    const common = {
      batch:v.batch, subject:hero.id, skin, revision:"fixed-02",
      identityRevision:hero.revision, skinRevision:revision, locks:hero.locks,
      references:[hero.reference,...references],
    };
    const {subject,heightCm,hair,face,sides} = hero.locks;
    const prompt = `${subject}，${heightCm}cm。${hair}。${face}。${sides}。${look}
单人整身，现代日系手绘动画，暖深褐变线，三阶赛璐璐，无字无水印。`;
    return groups.flatMap(usage => {
      const id = [v.batch,hero.id,skin,usage].join("/");
      const review = ["原图与本帧脸发、左右及五金对照","日常与雨天同姿全身对照"];
      if (!Object.hasOwn(actions,usage)) return [{
        ...common,id,usage,heads:7,review:[...review,"四头身与自然比例身份对照"],
        prompt:`${prompt}自然七头身，非Q版。\n${text(usage==="dialogue"?"A":"B")}`,
      }];
      const cast = usage === "staff-cast";
      const staff = cast || usage === "staff-hit";
      const frames = actions[usage].map((pose,index) => ({
        index,pose,...(cast ? {instruction:castPoses[index]} : {}),
        foot:null,...(staff ? {staffTip:null} : {}),
      }));
      const sequence = frames.map(f => f.instruction ? `${f.pose}：${f.instruction}` : f.pose);
      const layout = cast ? "三列两排正方格，先上后下" : "单排等宽格";
      return views.map(direction => ({
        ...common,id:`${id}/${direction}`,usage,direction,heads:4,
        ...(staff ? {sourceManifest:"arena/tools/hd2d/studio/identity/cast-source.json"} : {}),
        prompt:`${prompt}严格四头身，${directions[direction]}，纯白无阴影。${layout}，从左到右：${sequence.join(" → ")}。同机位同尺度同地线，完整入格。${staff?hero.locks.staff+"。参考仅取握法和杖形，服装以本套为准。":"双手空手。"}`,
        columns:cast ? 3 : frames.length, frames,
        review:[...review,"同动作各方向并排","逐帧叠合脚点与身高",...(staff?["右手握杖与杖尖轨迹连拍"]:[])],
      }));
    });
  });
}
