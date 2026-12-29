# Patchbay model menu

A small popup for choosing an agent's model and reasoning level. It is a part of the Patchbay chat, not a mod to install by itself.

![Patchbay model menu](preview.png)

## What you see

A 300px box, panel `#1e1f22` with a `#393b40` border, radius 8, Inter 12.5px: the heading "Model"; a scrolling list of 30px rows with a check on the chosen model, grouped under provider names where there are any; a line; "Reasoning" with level chips (26px); after a change, a blue button "Switch to …" or "Restart with …".

## How it behaves

A click on a row or chip only selects. The button sends the choice and closes the popup. It shows no agent status.

## Built from

One `View`, opened by the chat with `openOverlay({mod: "patchbay-models", kind: "popup", frame: "none"})`. `props`: the agent's address, the current model and level, the menu (models with their levels), words, colours, sizes, the height, and whether the switch happens in place. The choice goes out with `setShared("patchbay.chat.restartreq", …)`, then `closeOverlay`. No programs.

## Watch out

The caller must work out the popup's height before opening it. Without `props` the view is empty.

## Done when

Opened from the chat, it lists the running agent's models with the current one checked, and the button changes the model.
