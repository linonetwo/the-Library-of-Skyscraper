/** Use delivered wardrobe layers only when the authoritative pose can represent them. */
export function liveWardrobeEligible(input:{top?:string;direction:string;action:string;requestedAction?:string;moving:boolean;weapon?:boolean;cargo:number;hasCoats:boolean}):boolean {
 return (input.top==='ink'||input.top==='field') && input.direction==='SW' && input.hasCoats && input.action==='idle' && (!input.requestedAction||input.requestedAction==='idle') && !input.moving && !input.weapon && !input.cargo;
}
