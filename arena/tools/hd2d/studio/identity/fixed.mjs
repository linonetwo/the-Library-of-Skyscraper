import {readFileSync} from "node:fs";
import {parseArgs} from "node:util";

const directions = {front:"正面", back:"背面", left:"朝画面左", right:"朝画面右"};
const actions = {
  idle:["站稳", "吸气抬肩"],
  walk:["左脚着地", "右脚经过", "右脚着地", "左脚经过"],
  "staff-hit":["持杖戒备", "受击后仰", "屈膝缓冲", "重新站稳"],
};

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
      batch:v.batch, subject:hero.id, skin, revision:"fixed-01",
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
      const staff = usage === "staff-hit";
      return views.map(direction => ({
        ...common,id:`${id}/${direction}`,usage,direction,heads:4,
        prompt:`${prompt}严格四头身，${directions[direction]}，纯白无阴影。从左到右单排等宽格：${actions[usage].join(" → ")}。同机位同尺度同地线。${staff?"本人左手始终握深棕木杖，黄铜杖尖完整入格。":"双手空手。"}`,
        frames:actions[usage].map((pose,index) => ({
          index,pose,foot:null,...(staff ? {staffTip:null} : {}),
        })),
        review:[...review,"同动作各方向并排","逐帧叠合脚点与身高",...(staff?["受击握手与杖尖轨迹连拍"]:[])],
      }));
    });
  });
}
