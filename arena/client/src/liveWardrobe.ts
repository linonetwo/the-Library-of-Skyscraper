/** Resolve a static override only for a delivered direction and eligible authoritative pose. */
export function resolveLiveWardrobe<D extends string>(input:{direction:D;top?:string;outfit:string;hair:string;mantle?:boolean;action:string;requestedAction?:string;moving:boolean;weapon?:boolean;cargo:number;hasCoats:boolean}) {
 if((input.top!=='ink'&&input.top!=='field')||!input.hasCoats||input.action!=='idle'||(input.requestedAction&&input.requestedAction!=='idle')||input.moving||input.weapon||input.cargo)return undefined;
 if(input.hair!=='ivory'&&input.hair!=='midnight')return undefined;
 return {direction:input.direction,coat:input.top as 'ink'|'field',hair:input.hair==='ivory'?'bob' as const:'bun' as const,mantle:input.mantle??(input.outfit==='scholar')};
}
