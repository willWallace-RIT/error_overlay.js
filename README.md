# error_overlay.js

Mobile-friendly Passive js console
allowing console viewing on mobile browser platforms

## to use:
--in html:

```
<script type="module" src="./error_overlay.js"></script>
```

--in js

```
import "./error_overlay.js";
```


##local server injection

normie:
```
python3 console_proxy.py --target http://127.0.0.1:8000 --overlay-file ./error_overlay.js
```

inlinining:
```
python3 console_proxy.py --target http://127.0.0.1:8000 --overlay-file ./error_overlay.js --inline
```

custom_branching:
```
python3 console_proxy.py --target http://127.0.0.1:8000 --overlay-url https://raw.githubusercontent.com/willWallace-RIT/error_overlay.js/master/dist/error_overlay.min.js
```
