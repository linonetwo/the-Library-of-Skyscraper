# Generated tower binding in the ordinary Session

`Session::new_tower_bound` is an internal server seam for an already generated
map package. It holds the immutable typed map and its Wiki MapIdentity, checks
the v1 canonical geometry hash, parses the 64-bit seed from hex, and assigns a
fresh instance UUID. It does not regenerate geometry on join or on checkpoint
restore. This first version stores the immutable package in the private
checkpoint; before matches ship it belongs in an immutable archive addressed
by hash, with the dynamic checkpoint referencing it.

The normal owner join and ECS actor slots are reused. A map must contain 2–4
distinct home rooms with three spawn slots each. Slots must reference walkable
support in that home, with clearance and non-overlapping actor bodies. The v1
format does not label slot roles; order is canonical ID order for both seats
and slots, assigning scout, gatherer, then guard. A future explicit role
mapping would require a versioned contract rather than relying on source array
order. A team gets all three real footpoints, floor IDs and supporting surface
IDs, and no legacy `room-0` buildings or enemies.

The public M0 study's two single-slot seats share F0/room; M1a's private trial
has one single-slot seat. Neither satisfies the match constructor. The
two-owner test assembles explicit seat references on existing surfaces solely
to exercise binding. The real generated package must supply separate home
Room records with actual surface slots, as well as warehouse/core/resource
slot registrations and the tower runtime state that owns them. Legacy Room
q/r and static travel tables are not used as replacements.

This is unexposed setup, with simulation version 9 reserved for serialized
tower state. No route creates it. The ordinary seven-room clock, commands,
and replay interpreter do not run for the bound tower while the tower
runtime is absent. Its internal snapshot is not an observer view: before
routing any bound session, an owner projection must filter actors, rooms and
known geometry independently of the renderer. No production map, scoring,
target list, or playable match has been added by this seam.
