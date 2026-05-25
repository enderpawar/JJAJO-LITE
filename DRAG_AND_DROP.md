# Timeline Drag and Drop

## Behavior

- Timeline cards follow the active pointer at pixel precision while dragging.
- Displayed preview times and persisted schedule times snap to 10-minute increments.
- Schedule persistence happens only when the pointer drag completes.
- New optimistic schedules keep their dragged time when the temporary id is replaced by the server id.

## Implementation Rules

- Card movement uses Pointer Events, `requestAnimationFrame`, and direct DOM style updates.
- Framer Motion is used for mount/hover animation, not for timeline drag positioning.
- During move drag, the card is translated with `translate3d(0, y, 0)`.
- During resize drag, `top` and `height` are updated directly on the active card.
- React state is not updated on every pointer move.
- Time preview text is updated through DOM refs only when the snapped label changes.

## Auto Scroll

- While dragging, the timeline scroll container checks the pointer against an 88px edge zone.
- Scroll speed increases with edge-zone depth and is capped at 900px per second.
- Scroll motion is `dt` based inside the RAF loop, so 60Hz, 120Hz, and 144Hz displays keep the same perceived speed.
- Drag delta includes both pointer movement and `scrollTop` movement, keeping the card under the finger during auto-scroll.

## Persistence

- Move and resize compute final start/end pixels at pointer release.
- Final times are snapped to 10-minute increments through `pixelToTime`.
- Store update order remains `updateTodo` first, then `updateSchedule`.
- Optimistic `opt-*` schedules skip server update until the server-created id is available.

## Resize Constraints

- Minimum block height is 72px.
- Timeline pixel range is clamped to `0..2400`.
- Start resize cannot cross `end - 72px`.
- End resize cannot cross `start + 72px`.
