import * as THREE from 'three';
import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js';

let camera, scene, renderer, controls;
const walls = []; 
let raycaster;

// Input state
let moveForward = false;
let moveBackward = false;
let moveLeft = false;
let moveRight = false;
let canJump = false;

// Physics state
let prevTime = performance.now();
const velocity = new THREE.Vector3();
const direction = new THREE.Vector3();
let playerGroup;
let isPointerLocked = false;
let rotX = 0; 
let rotY = 0; 

const isMobile = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0);

// UI
const menuScreen = document.getElementById('menu-screen');
const winScreen = document.getElementById('win-screen');

// Audio
const bgMusic = document.getElementById('bg-music');
const playMusicBtn = document.getElementById('play-music-btn');
const muteMusicBtn = document.getElementById('mute-music-btn');

bgMusic.volume = 0.3;
playMusicBtn.addEventListener('click', () => {
    bgMusic.play();
    playMusicBtn.classList.add('hidden');
    muteMusicBtn.classList.remove('hidden');
});
muteMusicBtn.addEventListener('click', () => {
    bgMusic.pause();
    muteMusicBtn.classList.add('hidden');
    playMusicBtn.classList.remove('hidden');
});

let gameState = 'menu';
let mazeSize = 15; // Starting size
let goalMesh;
let monsterMesh;
let speedBoosts = [];
let speedBoostTimer = 0;
const deathScreen = document.getElementById('death-screen');

init();
animate();

function init() {
    scene = new THREE.Scene();
    
    // Realistic dark atmosphere
    scene.background = new THREE.Color( 0x111116 ); 
    scene.fog = new THREE.FogExp2( 0x111116, 0.04 ); // Dense fog for spooky/realistic feel
    
    // Lighting
    const hemiLight = new THREE.HemisphereLight( 0x8888aa, 0x11111b, 0.2 ); // Dim ambient
    scene.add( hemiLight );
    
    // Moon/Main light
    const dirLight = new THREE.DirectionalLight( 0x99aacc, 0.5 );
    dirLight.position.set( 50, 100, 50 );
    dirLight.castShadow = true;
    dirLight.shadow.mapSize.width = 2048;
    dirLight.shadow.mapSize.height = 2048;
    dirLight.shadow.camera.near = 0.5;
    dirLight.shadow.camera.far = 200;
    dirLight.shadow.camera.left = -100;
    dirLight.shadow.camera.right = 100;
    dirLight.shadow.camera.top = 100;
    dirLight.shadow.camera.bottom = -100;
    dirLight.shadow.bias = -0.0005;
    scene.add( dirLight );

    // Player/Camera Setup (First Person)
    camera = new THREE.PerspectiveCamera( 75, window.innerWidth / window.innerHeight, 0.1, 1000 );
    
    playerGroup = new THREE.Group();
    // Add a point light to the player (like a flashlight or glowing aura)
    const playerLight = new THREE.PointLight(0xffddaa, 1.0, 30);
    playerLight.position.set(0, 1.5, 0);
    playerLight.castShadow = true;
    playerGroup.add(playerLight);

    // Only add a visible body if we want to cast distinct shadows in first person
    // But since it's first-person, let's add a "dummy" invisible mesh that casts a shadow, 
    // or just attach the light. To be safe we'll make a shadow caster.
    const currentSkin = localStorage.getItem('zyn_skin') || 'default';
    let bodyMat;
    if (currentSkin === 'rasha') {
        bodyMat = new THREE.MeshStandardMaterial({ color: 0xff66b2, roughness: 0.8 }); // Pink top
    } else {
        bodyMat = new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 0.8 }); // Black jacket
    }
    
    // Create a body block just for raycasting/shadows
    const bodyGeo = new THREE.BoxGeometry(1.2, 1.5, 0.6);
    const body = new THREE.Mesh(bodyGeo, bodyMat);
    body.position.y = 0.75;
    body.castShadow = true;
    playerGroup.add(body);
    
    scene.add(playerGroup);

    // Controls
    document.addEventListener('pointerlockchange', () => {
        isPointerLocked = document.pointerLockElement === document.body;
        if (isPointerLocked) {
            gameState = 'playing';
            menuScreen.classList.add('hidden');
            winScreen.classList.add('hidden');
            deathScreen.classList.add('hidden');
            prevTime = performance.now();
        } else {
            if(gameState === 'playing') {
                gameState = 'menu';
                menuScreen.classList.remove('hidden');
            }
        }
    });

    document.addEventListener('mousemove', (e) => {
        if (!isPointerLocked) return;
        const sensitivity = 0.002;
        rotY -= e.movementX * sensitivity;
        rotX -= e.movementY * sensitivity;
        rotX = Math.max(-Math.PI/2 + 0.1, Math.min(Math.PI/2 - 0.1, rotX));
    });

    menuScreen.addEventListener( 'click', (e) => {
        if(e.target.closest('#music-player')) return; 
        if (isMobile) {
            gameState = 'playing';
            menuScreen.classList.add('hidden');
            winScreen.classList.add('hidden');
            deathScreen.classList.add('hidden');
            prevTime = performance.now();
        } else {
            document.body.requestPointerLock();
        }
    });
    
    winScreen.addEventListener( 'click', (e) => { 
        if(e.target.closest('#music-player')) return;
        mazeSize += 4; // Increase difficulty
        generateMazeLevel(); 
        if (isMobile) {
            gameState = 'playing';
            winScreen.classList.add('hidden');
            prevTime = performance.now();
        } else {
            document.body.requestPointerLock();
        }
    });

    deathScreen.addEventListener( 'click', (e) => { 
        if(e.target.closest('#music-player')) return;
        generateMazeLevel(); 
        if (isMobile) {
            gameState = 'playing';
            deathScreen.classList.add('hidden');
            prevTime = performance.now();
        } else {
            document.body.requestPointerLock();
        }
    });

    // Input listening
    const onKeyDown = function ( event ) {
        switch ( event.code ) {
            case 'ArrowUp': case 'KeyW': moveForward = true; break;
            case 'ArrowLeft': case 'KeyA': moveLeft = true; break;
            case 'ArrowDown': case 'KeyS': moveBackward = true; break;
            case 'ArrowRight': case 'KeyD': moveRight = true; break;
            case 'Space': 
                if (canJump === true) velocity.y += 20;
                canJump = false;
                break;
        }
    };

    const onKeyUp = function ( event ) {
        switch ( event.code ) {
            case 'ArrowUp': case 'KeyW': moveForward = false; break;
            case 'ArrowLeft': case 'KeyA': moveLeft = false; break;
            case 'ArrowDown': case 'KeyS': moveBackward = false; break;
            case 'ArrowRight': case 'KeyD': moveRight = false; break;
        }
    };

    document.addEventListener( 'keydown', onKeyDown );
    document.addEventListener( 'keyup', onKeyUp );

    raycaster = new THREE.Raycaster( new THREE.Vector3(), new THREE.Vector3( 0, -1, 0 ), 0, 10 );

    renderer = new THREE.WebGLRenderer( { antialias: true } );
    renderer.setPixelRatio( window.devicePixelRatio );
    renderer.setSize( window.innerWidth, window.innerHeight );
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    document.body.appendChild( renderer.domElement ); 

    window.addEventListener( 'resize', onWindowResize );
    
    generateMazeLevel();
}

function generateMaze(width, height) {
    // 0 = path, 1 = wall
    const maze = [];
    for (let y = 0; y < height; y++) {
        maze[y] = [];
        for (let x = 0; x < width; x++) {
            maze[y][x] = 1;
        }
    }

    function carve(x, y) {
        const dirs = [ [0, -2], [0, 2], [-2, 0], [2, 0] ];
        dirs.sort(() => Math.random() - 0.5);

        for (let i = 0; i < dirs.length; i++) {
            const dx = dirs[i][0];
            const dy = dirs[i][1];
            const nx = x + dx;
            const ny = y + dy;

            if (nx > 0 && nx < width - 1 && ny > 0 && ny < height - 1 && maze[ny][nx] === 1) {
                maze[y + dy / 2][x + dx / 2] = 0;
                maze[ny][nx] = 0;
                carve(nx, ny);
            }
        }
    }

    maze[1][1] = 0;
    carve(1, 1);
    
    // Ensure goal is reachable (putting it near the end)
    maze[height-2][width-2] = 0;
    maze[height-2][width-3] = 0;
    maze[height-3][width-2] = 0;

    return maze;
}

function generateMazeLevel() {
    walls.forEach(obj => scene.remove(obj));
    walls.length = 0;
    if (goalMesh) scene.remove(goalMesh);
    if (monsterMesh) scene.remove(monsterMesh);
    speedBoosts.forEach(obj => scene.remove(obj));
    speedBoosts.length = 0;
    speedBoostTimer = 0;

    const gridSize = 4; // Width/depth of each block
    const wallHeight = 6;
    
    const mazeMap = generateMaze(mazeSize, mazeSize);

    // Materials
    const wallGeo = new THREE.BoxGeometry(gridSize, wallHeight, gridSize);
    // Dark Brick/Stone texture simulation
    const wallMat = new THREE.MeshStandardMaterial({ 
        color: 0x444444, 
        roughness: 0.9, 
        metalness: 0.1 
    }); 

    // Floor
    const floorGeo = new THREE.PlaneGeometry(mazeSize * gridSize, mazeSize * gridSize);
    const floorMat = new THREE.MeshStandardMaterial({ 
        color: 0x223322, // Dark mossy ground
        roughness: 1.0, 
        metalness: 0.0 
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    // Offset floor to match center of maze
    floor.position.set((mazeSize * gridSize)/2 - gridSize/2, 0, (mazeSize * gridSize)/2 - gridSize/2);
    scene.add(floor);
    walls.push(floor);

    // Build walls
    for (let z = 0; z < mazeSize; z++) {
        for (let x = 0; x < mazeSize; x++) {
            if (mazeMap[z][x] === 1) {
                const wall = new THREE.Mesh(wallGeo, wallMat);
                wall.position.set(x * gridSize, wallHeight / 2, z * gridSize);
                wall.castShadow = true;
                wall.receiveShadow = true;
                scene.add(wall);
                walls.push(wall);
            }
        }
    }

    // Goal
    const goalGeo = new THREE.CylinderGeometry(1, 1, 4, 16);
    const goalMat = new THREE.MeshStandardMaterial({ color: 0xFFD700, emissive: 0xFFaa00, emissiveIntensity: 0.5 });
    goalMesh = new THREE.Mesh(goalGeo, goalMat);
    goalMesh.position.set((mazeSize - 2) * gridSize, 2, (mazeSize - 2) * gridSize);
    goalMesh.castShadow = true;
    scene.add(goalMesh);
    
    // Add pulsing light to goal
    const goalLight = new THREE.PointLight(0xFFaa00, 1.5, 15);
    goalMesh.add(goalLight);

    // Spawn Monster
    const monsterGeo = new THREE.SphereGeometry(1.5, 16, 16);
    const monsterMat = new THREE.MeshStandardMaterial({ color: 0xff0000, emissive: 0xaa0000, emissiveIntensity: 1.0 });
    monsterMesh = new THREE.Mesh(monsterGeo, monsterMat);
    monsterMesh.position.set((mazeSize - 2) * gridSize, 2, 2 * gridSize); 
    const monsterLight = new THREE.PointLight(0xff0000, 2.0, 20);
    monsterMesh.add(monsterLight);
    scene.add(monsterMesh);

    // Spawn Speed Boosts
    const boostGeo = new THREE.BoxGeometry(1, 1, 1);
    const boostMat = new THREE.MeshStandardMaterial({ color: 0x00ffff, emissive: 0x00ffff, emissiveIntensity: 0.8 });
    for (let i = 0; i < 5; i++) {
        let bx = Math.floor(Math.random() * (mazeSize - 2)) + 1;
        let bz = Math.floor(Math.random() * (mazeSize - 2)) + 1;
        if (mazeMap[bz] && mazeMap[bz][bx] === 0) {
            const boost = new THREE.Mesh(boostGeo, boostMat);
            boost.position.set(bx * gridSize, 1.5, bz * gridSize);
            const boostLight = new THREE.PointLight(0x00ffff, 1.0, 10);
            boost.add(boostLight);
            scene.add(boost);
            speedBoosts.push(boost);
        }
    }

    // Spawn Player
    playerGroup.position.set(1 * gridSize, 1, 1 * gridSize);
    velocity.set(0,0,0);
    rotY = Math.PI / 4; // Face diagonally into the maze center somewhat
    rotX = 0;
}

function onWindowResize() {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize( window.innerWidth, window.innerHeight );
}

function triggerWin() {
    if(gameState === 'win') return;
    gameState = 'win';
    document.exitPointerLock();
    winScreen.classList.remove('hidden');
}

function triggerDeath() {
    if(gameState === 'dead') return;
    gameState = 'dead';
    document.exitPointerLock();
    deathScreen.classList.remove('hidden');
}

function checkCollision(pos, radius) {
    // Basic AABB collision with maze walls
    for (let i = 0; i < walls.length; i++) {
        const wall = walls[i];
        if (wall.geometry.type === 'BoxGeometry') {
            const box = new THREE.Box3().setFromObject(wall);
            // Ignore Y for top-down sliding
            const minX = box.min.x - radius;
            const maxX = box.max.x + radius;
            const minZ = box.min.z - radius;
            const maxZ = box.max.z + radius;
            
            if (pos.x > minX && pos.x < maxX && pos.z > minZ && pos.z < maxZ && pos.y < box.max.y) {
                return true;
            }
        }
    }
    return false;
}

function animate() {
    requestAnimationFrame( animate );
    const time = performance.now();

    if ( isPointerLocked === true || (isMobile && gameState === 'playing') ) {
        const delta = Math.min(( time - prevTime ) / 1000, 0.1); // cap delta to prevent tunneling

        velocity.x -= velocity.x * 10 * delta; 
        velocity.z -= velocity.z * 10 * delta;
        velocity.y -= 80 * delta; // Gravity

        direction.z = Number( moveForward ) - Number( moveBackward );
        direction.x = Number( moveRight ) - Number( moveLeft );
        direction.normalize();

        const moveVec = new THREE.Vector3(direction.x, 0, -direction.z);
        moveVec.applyAxisAngle(new THREE.Vector3(0,1,0), rotY); 

        if ( moveForward || moveBackward || moveLeft || moveRight ) {
            velocity.x += moveVec.x * 150.0 * delta;
            velocity.z += moveVec.z * 150.0 * delta;
        }
        
        if (speedBoostTimer > 0) {
            speedBoostTimer -= delta;
        }

        // Clamp speed
        const maxSpeed = speedBoostTimer > 0 ? 30.0 : 15.0; // Sprint if boosted
        const currentSpeed = Math.sqrt(velocity.x * velocity.x + velocity.z * velocity.z);
        if (currentSpeed > maxSpeed) {
            const ratio = maxSpeed / currentSpeed;
            velocity.x *= ratio;
            velocity.z *= ratio;
        }

        // Floor collision
        if (playerGroup.position.y < 1.0) {
            velocity.y = 0;
            playerGroup.position.y = 1.0;
            canJump = true;
        }

        // Horizontal Collision with sliding
        const radius = 0.5;
        let pX = playerGroup.position.x;
        let pZ = playerGroup.position.z;
        
        let nextX = pX + velocity.x * delta;
        let nextZ = pZ + velocity.z * delta;

        // X axis collision
        if (!checkCollision(new THREE.Vector3(nextX, playerGroup.position.y, pZ), radius)) {
            playerGroup.position.x = nextX;
        } else {
            velocity.x = 0;
        }

        // Z axis collision
        if (!checkCollision(new THREE.Vector3(playerGroup.position.x, playerGroup.position.y, nextZ), radius)) {
            playerGroup.position.z = nextZ;
        } else {
            velocity.z = 0;
        }

        playerGroup.position.y += velocity.y * delta; 
        playerGroup.rotation.y = rotY;

        // Camera is effectively inside the player's head
        camera.position.copy(playerGroup.position);
        camera.position.y += 0.5; // Eye height
        
        // Apply Mouse Look
        const targetQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(rotX, rotY, 0, 'YXZ'));
        camera.quaternion.copy(targetQ);

        // Win Condition
        if (goalMesh) {
            const dist = playerGroup.position.distanceTo(goalMesh.position);
            if (dist < 2.0) {
                triggerWin();
            }
            
            // Goal pulse effect
            if (goalMesh.children.length > 0) {
                const light = goalMesh.children[0];
                light.intensity = 1.5 + Math.sin(time * 0.005) * 0.5;
            }
        }
        
        // Speed Boost Collection
        for (let i = speedBoosts.length - 1; i >= 0; i--) {
            const boost = speedBoosts[i];
            if (playerGroup.position.distanceTo(boost.position) < 2.0) {
                scene.remove(boost);
                speedBoosts.splice(i, 1);
                speedBoostTimer = 5.0; 
            } else {
                boost.rotation.x += delta;
                boost.rotation.y += delta;
            }
        }

        // Monster Stalker Logic
        if (monsterMesh) {
            const mSpeed = 4.0 + (mazeSize * 0.1); 
            const dirToPlayer = new THREE.Vector3().subVectors(playerGroup.position, monsterMesh.position);
            dirToPlayer.y = 0; 
            if (dirToPlayer.lengthSq() > 0.001) dirToPlayer.normalize();
            
            monsterMesh.position.x += dirToPlayer.x * mSpeed * delta;
            monsterMesh.position.z += dirToPlayer.z * mSpeed * delta;
            monsterMesh.position.y = 2 + Math.sin(time * 0.005) * 0.5; 
            
            if (playerGroup.position.distanceTo(monsterMesh.position) < 2.0) {
                triggerDeath();
            }
        }
    }

    prevTime = time;
    renderer.render( scene, camera );
}

// Touch controls setup
const joystickZone = document.getElementById('joystick-zone');
const joystickStick = document.getElementById('joystick-stick');
const jumpButton = document.getElementById('jump-button');
const lookZone = document.getElementById('look-zone');

let joystickCenter = { x: 0, y: 0 };
let joystickActive = false;
let joystickId = null;

let lookActive = false;
let lookId = null;
let lastLookX = 0;
let lastLookY = 0;

if (joystickZone) {
    joystickZone.addEventListener('touchstart', (e) => {
        e.preventDefault();
        const touch = e.changedTouches[0];
        joystickId = touch.identifier;
        joystickActive = true;
        const rect = joystickZone.getBoundingClientRect();
        // Base is bottom-left
        joystickCenter = {
            x: rect.left + 75, // zone is 150x150, base is 120x120 within it, bottom-left aligned
            y: rect.bottom - 75
        };
        updateJoystick(touch);
    }, { passive: false });

    joystickZone.addEventListener('touchmove', (e) => {
        e.preventDefault();
        if (!joystickActive) return;
        for (let i = 0; i < e.changedTouches.length; i++) {
            if (e.changedTouches[i].identifier === joystickId) {
                updateJoystick(e.changedTouches[i]);
            }
        }
    }, { passive: false });

    const endJoystick = (e) => {
        e.preventDefault();
        if (!joystickActive) return;
        for (let i = 0; i < e.changedTouches.length; i++) {
            if (e.changedTouches[i].identifier === joystickId) {
                joystickActive = false;
                joystickId = null;
                joystickStick.style.transform = `translate(-50%, -50%)`;
                moveForward = false;
                moveBackward = false;
                moveLeft = false;
                moveRight = false;
            }
        }
    };
    joystickZone.addEventListener('touchend', endJoystick);
    joystickZone.addEventListener('touchcancel', endJoystick);
}

function updateJoystick(touch) {
    const dx = touch.clientX - joystickCenter.x;
    const dy = touch.clientY - joystickCenter.y;
    // Base radius is 60 (120/2)
    const distance = Math.min(60, Math.sqrt(dx * dx + dy * dy));
    const angle = Math.atan2(dy, dx);
    
    const stickX = distance * Math.cos(angle);
    const stickY = distance * Math.sin(angle);
    
    joystickStick.style.transform = `translate(calc(-50% + ${stickX}px), calc(-50% + ${stickY}px))`;

    const threshold = 15;
    moveRight = stickX > threshold;
    moveLeft = stickX < -threshold;
    moveBackward = stickY > threshold;
    moveForward = stickY < -threshold;
}

if (jumpButton) {
    jumpButton.addEventListener('touchstart', (e) => {
        e.preventDefault();
        if (typeof jumpBufferCounter !== 'undefined') {
            jumpBufferCounter = JUMP_BUFFER_TIME;
        } else if (typeof canJump !== 'undefined' && canJump) {
            velocity.y += 20; 
            canJump = false;
        }
    }, { passive: false });
    
    jumpButton.addEventListener('touchend', (e) => {
        e.preventDefault();
        if (typeof velocity !== 'undefined' && velocity.y > 0) {
            velocity.y *= 0.25;
        }
    });
}

if (lookZone) {
    lookZone.addEventListener('touchstart', (e) => {
        e.preventDefault();
        if (lookActive) return; 
        const touch = e.changedTouches[0];
        lookId = touch.identifier;
        lookActive = true;
        lastLookX = touch.clientX;
        lastLookY = touch.clientY;
    }, { passive: false });

    lookZone.addEventListener('touchmove', (e) => {
        e.preventDefault();
        if (!lookActive) return;
        for (let i = 0; i < e.changedTouches.length; i++) {
            if (e.changedTouches[i].identifier === lookId) {
                const touch = e.changedTouches[i];
                const dx = touch.clientX - lastLookX;
                const dy = touch.clientY - lastLookY;
                
                const sensitivity = 0.005; // Touch sensitivity
                rotY -= dx * sensitivity;
                rotX -= dy * sensitivity;
                rotX = Math.max(-Math.PI/2 + 0.1, Math.min(Math.PI/2 - 0.1, rotX));
                
                lastLookX = touch.clientX;
                lastLookY = touch.clientY;
            }
        }
    }, { passive: false });

    const endLook = (e) => {
        e.preventDefault();
        if (!lookActive) return;
        for (let i = 0; i < e.changedTouches.length; i++) {
            if (e.changedTouches[i].identifier === lookId) {
                lookActive = false;
                lookId = null;
            }
        }
    };
    lookZone.addEventListener('touchend', endLook);
    lookZone.addEventListener('touchcancel', endLook);
}
