import type {Point3Milli, TowerMap} from './mapTypes';
export type StudyPose={id:string;roomId:string;surfaceId:string;point:Point3Milli};
export type TowerStudyDTO={kind:'towerStudy';mapInstanceId:string;geometryHash:string;map:TowerMap;subjectPoses:StudyPose[];viewScope:'public-fixture'};
export type StudyCamera={scale:number;x:number;y:number};
export const scenePoint=(p:Point3Milli)=>({x:(p.x-p.y)*.064,y:(p.x+p.y)*.032-p.z*.078384});
