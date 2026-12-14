# Hardware and installation

## Phone in a stand

1. Use a rigid stand or dash mount that does not block the view of the road or any airbag.
2. Place the phone on the dashboard or near the base of the windscreen, in front of or slightly to the side of the steering wheel.
3. Distance from face: 40 to 70 cm. Inside this range both eyes span roughly 60 to 140 pixels at 640x480, which the placement check requires.
4. Height: at or slightly below eye level. Camera pitch up to 20 degrees towards the face is acceptable. Avoid a view from far below, because eyelids and the nostril area dominate.
5. Angle: aim the front camera at the face, rotated no more than about 20 degrees from the line between camera and nose. The steering wheel rim must not cross the eyes.
6. Orientation: portrait or landscape both work. Landscape gives a wider field when the phone sits to the side.
7. Power: connect to a vehicle charger. Detection is demanding and heats the phone. Keep it out of direct sunlight, and use a vent mount fan or keep the vents open if it warms.
8. Settings: disable auto-lock, turn off silent mode and set the media volume high. Keep the screen on and the app in the foreground.

The setup screen checks face presence, centring, distance and lighting live. Fix every item marked Check before starting.

## USB webcam on a computer

- Use a webcam with at least 720p and a wide dynamic range. Mount it on the upper edge of the instrument cluster or on top of the dashboard, 50 to 70 cm from the face, facing the driver.
- Route the cable so it cannot catch on the gear lever, the hands or the airbag cover. Use a locking or right-angle connector.
- Select the camera in the setup screen. The application labels it as a webcam and does not mirror-flip it as a rear camera.

### Raspberry Pi, mini PC or head unit

- A Raspberry Pi 5 or an x86 mini PC runs the application in Chromium. A Pi 4 may need the reduced quality mode.
- Run the browser in kiosk mode pointing at the deployed address, for example `chromium --kiosk --use-fake-ui-for-media-stream <address>` on a dedicated device you control, or grant camera permission once.
- Use a stable vehicle power supply with a regulator for 12 V to 5 V, and a clean shutdown plan such as a delayed power-off relay.
- Android head units with a current Chromium-based browser work like a phone. Embedded system browsers often block camera access: use Chrome.
- Provide cooling and avoid enclosed spaces in sunlight.

## Night and low light

An ordinary camera needs light on the face. For night driving use an infrared-capable webcam with built-in IR LEDs (no IR cut filter) or add a small 850 nm IR illuminator pointed at the face. 940 nm emitters are invisible but weaker. Do not aim illuminators into the eyes at close range and keep them well within safe exposure limits. Dark glasses defeat both visible and near-infrared detection of the eyes.

## Power and connectivity

- Phones and mini PCs: continuous vehicle power.
- Data is optional. Without a connection, events are kept on the device and sent later.
- Disable battery optimisation for the browser if the vendor allows it.
