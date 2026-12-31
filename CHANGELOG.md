## 1.4
- Updated to Foundry V13. This version no longer runs on V12.
- DV tables are read from the new V13 roll table fields. The "SoF DV Table" macro has been updated to match.
- Fixed armor condition being calculated against the wrong maximum. "Swiss Cheese" and "Destroyed" could never appear.
- Fixed ranges marked "N/A" in a DV table showing as "DV NaN". They now show as "DV N/A".
- Fixed ranged weapon attachments (underbarrel weapons etc.) never appearing in the DV panel.
- Fixed Solo of Fortune support ignoring "Range Table: X" unless the label was bold.
- Fixed the Shotgun, Short Barrel Shotgun, Long Barrel Shotgun, Long Barrel Pistol and Bow range tables never being found.
- Corrected Shortbow at 101 to 200 m to N/A in the "SoF DV Table" macro.
- Fixed settings changed by the GM not reaching players until they reloaded.
- Fixed players getting an error when choosing "Don't show this warning again". The choice is now saved per client.

## 1.3
- Implemented support for the "Square Grid Diagonals" core setting.
- Added an adjustable scale override setting. (Per Client)
- Added an option to autoscale depending on the zoom so the hover info is always readable.

## 1.2
- Moved all hover panels to a single shared overlay container drawn above the token layer, so info panels can no longer render underneath adjacent tokens.
- Dropped lib-wrapper from the module's required dependencies.
- Rewrote the equipment panel to show one weapon per line instead of a single truncated comma-separated line.
- Made the equipment and DV panels size their width dynamically to fit their content (equipment capped with wrapping, DV growing so the tinted DV number always stays visible).
- Adding scaling code to ensure the Hover Info panels stay the correct size no matter the scene grid size settings.
- Bunch of bug fixes.