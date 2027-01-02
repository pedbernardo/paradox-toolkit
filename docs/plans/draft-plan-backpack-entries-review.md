# Draft Plan - Review of the `/content` and `/sprites` entries of `backpack`

This plan follows the conventions described in [docs/plans/README.md](README.md).

## References

- [docs/plans/README.md](README.md)
- [CONTEXT.md](../../CONTEXT.md)
- [ADR 0003 - `backpack` absorbs `thinger` and `spriter`](../adr/0003-backpack-absorbs-thinger-and-spriter.md)
- [Plan 04 - content and sprites](done-04-plan-backpack-content-sprites.md)

## Why

The entries were made to be used on their own, by us and by others: a `content.json`, or a sprite sheet for a website, without the **Asset Pack**. On 2027-01-02 no import of either was found in `paradox-lab`, `mapeditor` or `paradox-engine`, which use `/load` and the root. They stay until this review.

## Questions

- Who would use them today, and does `/load` or the command line already serve them?
- They build in a browser, which the root cannot, since it imports Node modules. Does anyone need that, and then why not `buildPack` too?
- Are `content.json` and the sprite sheet still formats of their own, or steps on the way to a pack?
- If they stay: are the README and an example enough for somebody outside to use them?
- If they go: do the functions leave the root and the command line as well?
