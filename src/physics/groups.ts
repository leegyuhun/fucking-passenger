// Collision groups (Rapier): membership in the high 16 bits, the groups a collider touches in the low 16 bits. Two
// colliders touch only when each one's filter holds the other's membership, so every pair is listed on both sides.
export const STATIC = 1, OBJECT = 2, PLAYER = 4, PIECE = 8, UPRIGHT = 16, RAGDOLL = 32;
export const groups = (member: number, filter: number): number => (member << 16) | filter;

export const STATIC_GROUPS = groups(STATIC, OBJECT | PIECE | RAGDOLL);
export const OBJECT_GROUPS = groups(OBJECT, STATIC | OBJECT | PLAYER | PIECE | UPRIGHT | RAGDOLL);
/** Just thrown: does not touch the thrower for a moment. */
export const OBJECT_NO_PLAYER = groups(OBJECT, STATIC | OBJECT | PIECE | UPRIGHT | RAGDOLL);
/** A held thing touches nothing: it is carried kinematically and may jump to the hold point (grab, view switch, fast
 *  turn), which would otherwise hit its neighbours at a huge speed and break them. */
export const OBJECT_HELD = groups(OBJECT, 0);
export const PLAYER_GROUPS = groups(PLAYER, OBJECT | PIECE | RAGDOLL);
export const PIECE_GROUPS = groups(PIECE, STATIC | OBJECT | PLAYER | PIECE | UPRIGHT | RAGDOLL);
/** An upright passenger (kinematic torso + head): things hit them, they shove things, the cabin does not stop them. */
export const UPRIGHT_GROUPS = groups(UPRIGHT, OBJECT | PIECE | RAGDOLL);
export const RAGDOLL_GROUPS = groups(RAGDOLL, STATIC | OBJECT | PLAYER | PIECE | UPRIGHT | RAGDOLL);
export const RAGDOLL_NO_PLAYER = groups(RAGDOLL, STATIC | OBJECT | PIECE | UPRIGHT | RAGDOLL);
export const RAGDOLL_HELD = groups(RAGDOLL, 0);
/** Touches nothing at all (an upright body while its passenger is a ragdoll). */
export const NO_GROUPS = groups(0, 0);

/** What a collider belongs to (collision events): kind in the high bits, index below. */
export const OWNER_OBJECT = 1, OWNER_UPRIGHT = 2, OWNER_PART = 3;
export const OWNER_SHIFT = 20;
export const owner = (kind: number, index: number): number => kind * (1 << OWNER_SHIFT) + index;
export const ownerKind = (code: number): number => Math.floor(code / (1 << OWNER_SHIFT));
export const ownerIndex = (code: number): number => code % (1 << OWNER_SHIFT);

/** Noise events the physics world reports (see PhysicsWorld.emit). */
/** Events: something broke; someone was knocked out; a ragdoll landed hard; something left through a breach (S5). */
export const EV_BREAK = 0, EV_KNOCKOUT = 1, EV_LAND = 2, EV_GONE = 3;
