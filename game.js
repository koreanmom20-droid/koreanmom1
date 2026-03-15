import * as THREE from 'three';
import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js';

let camera, scene, renderer, controls;
const objects = []; // Array holding solid platforms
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
let leftLeg, rightLeg, leftArm, rightArm; // For animation
let isPointerLocked = false;
let rotX = 0; // Camera pitch
let rotY = 0; // Character yaw
let walkTime = 0; // For leg animation pacing
let characterMeshGroup; // Inner group for flips
let isFlipping = false;
let flipAngle = 0;
let flipSpeed = 0;

// Advanced Jump State
let coyoteTimeCounter = 0;
const COYOTE_TIME = 0.15; // 150ms of grace period to jump after falling off an edge
let jumpBufferCounter = 0;
const JUMP_BUFFER_TIME = 0.15; // queue jump 150ms before landing

const isMobile = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0);

// UI Elements
const menuScreen = document.getElementById('menu-screen');
const deathScreen = document.getElementById('death-screen');
const winScreen = document.getElementById('win-screen');
const levelIndicator = document.getElementById('level-indicator');
const levelDisplay = document.getElementById('level-display');
const deathDisplay = document.getElementById('death-display');

// Custom Sound Effects
const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
function playJumpSound() {
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const osc = audioCtx.createOscillator();
    const gainNode = audioCtx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(300, audioCtx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(500, audioCtx.currentTime + 0.15);
    gainNode.gain.setValueAtTime(0.3, audioCtx.currentTime);
    gainNode.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.15);
    osc.connect(gainNode);
    gainNode.connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + 0.15);
}

// Typewriter effect variables
let typeInterval;
function typeLevelText(text, element) {
    if (typeInterval) clearInterval(typeInterval);
    element.innerText = '';
    let i = 0;
    typeInterval = setInterval(() => {
        if (i < text.length) {
            element.innerText += text.charAt(i);
            i++;
        } else {
            clearInterval(typeInterval);
        }
    }, 150);
}

// Audio Elements
const bgMusic = document.getElementById('bg-music');
const playMusicBtn = document.getElementById('play-music-btn');
const muteMusicBtn = document.getElementById('mute-music-btn');

bgMusic.volume = 0.3; // 30% volume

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

let gameState = 'menu'; // menu, playing, dead, win

// Check saved progress
let savedLevel = parseInt(localStorage.getItem('zyn_level')) || 0;
const currentSkin = localStorage.getItem('zyn_skin') || 'default';

if (currentSkin === 'rasha') {
    // If playing Rasha and haven't passed level 16 yet, start at level 16 (index 15)
    if (savedLevel < 15) {
        savedLevel = 15;
    }
}
let currentLevel = savedLevel;

let savedDeaths = parseInt(localStorage.getItem('zyn_deaths')) || 0;
let deathCount = savedDeaths;
if (deathDisplay) deathDisplay.innerText = 'Deaths: ' + deathCount;

// Generate 50 progressive levels
const levels = [];

for (let i = 0; i < 50; i++) {
    const level = [];

    // Start platform
    level.push({ x: 0, y: 0, z: 0, w: 10, h: 2, d: 10, type: 'start' });

    // Number of jumps increases with level
    const numJumps = 4 + Math.floor(i / 2); // More jumps per level now

    let currentX = 0;
    let currentY = 0;
    let currentZ = 0;

    // Width and depth decrease as levels increase (10 to 3) - HARDER
    const platformSize = Math.max(3.0, 10 - (i * 0.2));

    for (let j = 0; j < numJumps; j++) {
        // Gap gets longer as level increases (14 -> 28 max) - HARDER
        const gapZ = -(14 + Math.random() * (Math.min(14, i * 0.35)));

        // Add random X jumps (left/right) starting at higher levels
        const maxXOffset = Math.min(16, i * 0.4);
        const offsetX = (Math.random() - 0.5) * 2 * maxXOffset;

        // Add Y changes (elevation) - Higher elevations
        const offsetY = (Math.random() - 0.1) * (4 + Math.min(6, i * 0.2));

        currentX += offsetX;
        currentY += offsetY;
        currentZ += gapZ;

        level.push({ x: currentX, y: currentY, z: currentZ, w: platformSize, h: 2, d: platformSize, type: 'solid' });
    }

    // Goal
    level.push({ x: currentX, y: currentY + 2, z: currentZ - 20, w: Math.max(6, platformSize + 2), h: 2, d: Math.max(6, platformSize + 2), type: 'goal' });

    // Add lava underneath on higher levels
    if (i > 3) {
        level.push({ x: currentX / 2, y: -20, z: currentZ / 2, w: 200, h: 2, d: Math.abs(currentZ) + 100, type: 'lava' });
    }

    levels.push(level);
}

init();
animate();

function init() {
    // 1. Scene setup
    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0a0a0f);
    scene.fog = new THREE.Fog(0x0a0a0f, 0, 200); // dark fog for aesthetic

    // Lights - Improved for realism
    const hemiLight = new THREE.HemisphereLight( 0xffffff, 0x444455, 0.6 ); // Brightened ambient
    hemiLight.position.set( 0.5, 1, 0.75 );
    scene.add( hemiLight );
    
    // directional light creates a sun effect
    const dirLight = new THREE.DirectionalLight( 0xfff0dd, 1.2 ); // Warmer, brighter sun
    dirLight.position.set( 50, 100, 50 );
    dirLight.castShadow = true;
    dirLight.shadow.mapSize.width = 4096; // Ultra res shadows
    dirLight.shadow.mapSize.height = 4096;
    dirLight.shadow.camera.near = 0.5;
    dirLight.shadow.camera.far = 500;
    // Expand shadow camera bounds
    dirLight.shadow.camera.left = -150;
    dirLight.shadow.camera.right = 150;
    dirLight.shadow.camera.top = 150;
    dirLight.shadow.camera.bottom = -150;
    dirLight.shadow.bias = -0.0005; // Prevent shadow acne
    scene.add( dirLight );

    // Camera
    camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 1000);

    // Create the Player Character (Humanoid with a cool outfit)
    playerGroup = new THREE.Group();
    
    // Inner group to hinge the flip around the center of mass
    characterMeshGroup = new THREE.Group();
    characterMeshGroup.position.y = 1.5; // Offset by half character height roughly
    playerGroup.add(characterMeshGroup);
    
    let bodyMat, legMat, headMat;
    
    if (currentSkin === 'rasha') {
        bodyMat = new THREE.MeshStandardMaterial({ color: 0xff66b2, roughness: 0.8 }); // Pink top
        legMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 }); // White skirt/pants
        headMat = new THREE.MeshStandardMaterial({ color: 0xe0ac69, roughness: 0.4 }); // Skin tone
    } else {
        bodyMat = new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 0.8 }); // Black jacket
        legMat = new THREE.MeshStandardMaterial({ color: 0x1e3799, roughness: 0.9 }); // Blue jeans
        headMat = new THREE.MeshStandardMaterial({ color: 0xffd1b3, roughness: 0.4 }); // Skin tone
    }
    
    // Body (Jacket/Shirt)
    const bodyGeo = new THREE.BoxGeometry(1.2, 1.5, 0.6);
    const body = new THREE.Mesh(bodyGeo, bodyMat);
    body.position.y = 0.25; // 1.75 - 1.5
    characterMeshGroup.add(body);

    // Head
    const headGeo = new THREE.BoxGeometry(0.8, 0.8, 0.8);
    const head = new THREE.Mesh(headGeo, headMat);
    head.position.y = 1.5; // 3.0 - 1.5
    characterMeshGroup.add(head);
    
    // Hair for Rasha
    if (currentSkin === 'rasha') {
        const hairGeo = new THREE.BoxGeometry(0.9, 0.4, 0.9);
        const hairMat = new THREE.MeshStandardMaterial({ color: 0x3d2314, roughness: 0.9 }); // Brown Hair
        const hair = new THREE.Mesh(hairGeo, hairMat);
        hair.position.y = 1.9; // top of head
        characterMeshGroup.add(hair);
        
        // Ponytail
        const tailGeo = new THREE.BoxGeometry(0.3, 0.8, 0.3);
        const tail = new THREE.Mesh(tailGeo, hairMat);
        tail.position.set(0, 1.6, -0.5);
        characterMeshGroup.add(tail);
    }

    // Sunglasses
    const glassesGeo = new THREE.BoxGeometry(0.85, 0.2, 0.2);
    const glassesMat = new THREE.MeshStandardMaterial({ color: 0x000000, roughness: 0.1 });
    const glasses = new THREE.Mesh(glassesGeo, glassesMat);
    glasses.position.set(0, 1.6, -0.35); // 3.1 - 1.5
    characterMeshGroup.add(glasses);

    // Legs
    // If it's a skirt (Rasha), we can make it a single wider block at the top, but for animation ease, we'll keep dual legs styled as white leggings/skirt pieces
    const legGeo = new THREE.BoxGeometry(0.5, 1.5, 0.5);
    // Shift geometry down so the "hip" is the pivot point at y=0 local origin instead of center
    legGeo.translate(0, -0.75, 0); 
    
    leftLeg = new THREE.Mesh(legGeo, legMat);
    leftLeg.position.set(-0.35, 0.0, 0); // 1.5 - 1.5
    rightLeg = new THREE.Mesh(legGeo, legMat);
    rightLeg.position.set(0.35, 0.0, 0);
    characterMeshGroup.add(leftLeg);
    characterMeshGroup.add(rightLeg);

    // Arms
    const armGeo = new THREE.BoxGeometry(0.4, 1.4, 0.4);
    armGeo.translate(0, -0.7, 0); // Shoulder pivot point
    
    leftArm = new THREE.Mesh(armGeo, currentSkin === 'rasha' ? headMat : bodyMat); // Bare arms for Rasha
    leftArm.position.set(-0.8, 1.0, 0); // 2.5 - 1.5
    rightArm = new THREE.Mesh(armGeo, currentSkin === 'rasha' ? headMat : bodyMat);
    rightArm.position.set(0.8, 1.0, 0);
    characterMeshGroup.add(leftArm);
    characterMeshGroup.add(rightArm);

    // Enable shadows for all player parts
    characterMeshGroup.children.forEach(child => {
        child.castShadow = true;
        child.receiveShadow = true;
    });

    scene.add(playerGroup);

    // Setup custom pointer lock (We'll use document pointerLock instead of the FirstPerson add-on)
    document.addEventListener('pointerlockchange', () => {
        isPointerLocked = document.pointerLockElement === document.body;
        if (isPointerLocked) {
            gameState = 'playing';
            menuScreen.classList.add('hidden');
            deathScreen.classList.add('hidden');
            winScreen.classList.add('hidden');
            prevTime = performance.now();
        } else {
            if (gameState === 'playing') {
                gameState = 'menu';
                menuScreen.classList.remove('hidden');
            }
        }
    });

    document.addEventListener('mousemove', (e) => {
        if (!isPointerLocked) return;

        // Mouse look
        const sensitivity = 0.002;
        rotY -= e.movementX * sensitivity; // Turn character
        rotX -= e.movementY * sensitivity; // Move camera up/down

        // Clamp camera pitch so we don't flip upside down
        rotX = Math.max(-Math.PI / 2 + 0.1, Math.min(Math.PI / 2 - 0.1, rotX));
    });

    // Handling clicks on overlay screens to play
    menuScreen.addEventListener('click', (e) => {
        if (e.target.closest('#music-player')) return;
        if (isMobile) {
            gameState = 'playing';
            menuScreen.classList.add('hidden');
            deathScreen.classList.add('hidden');
            winScreen.classList.add('hidden');
            prevTime = performance.now();
        } else {
            document.body.requestPointerLock();
        }
    });

    deathScreen.addEventListener('click', (e) => {
        if (e.target.closest('#music-player')) return;
        initLevel(currentLevel);
        if (isMobile) {
            gameState = 'playing';
            deathScreen.classList.add('hidden');
            prevTime = performance.now();
        } else {
            document.body.requestPointerLock();
        }
    });

    winScreen.addEventListener('click', (e) => {
        if (e.target.closest('#music-player')) return;
        currentLevel++;
        if (currentLevel >= levels.length) currentLevel = 0; // loop back to 1
        
        // Save progress (if they surpassed their current saved progress)
        let highestSaved = parseInt(localStorage.getItem('zyn_level')) || 0;
        if (currentLevel > highestSaved) {
            localStorage.setItem('zyn_level', currentLevel.toString());
        }

        initLevel(currentLevel);
        if (isMobile) {
            gameState = 'playing';
            winScreen.classList.add('hidden');
            prevTime = performance.now();
        } else {
            document.body.requestPointerLock();
        }
    });

    // Input listening
    const onKeyDown = function (event) {
        switch (event.code) {
            case 'ArrowUp':
            case 'KeyW': moveForward = true; break;
            case 'ArrowLeft':
            case 'KeyA': moveLeft = true; break;
            case 'ArrowDown':
            case 'KeyS': moveBackward = true; break;
            case 'ArrowRight':
            case 'KeyD': moveRight = true; break;
            case 'Space':
                jumpBufferCounter = JUMP_BUFFER_TIME;
                break;
        }
    };

    const onKeyUp = function (event) {
        switch (event.code) {
            case 'ArrowUp':
            case 'KeyW': moveForward = false; break;
            case 'ArrowLeft':
            case 'KeyA': moveLeft = false; break;
            case 'ArrowDown':
            case 'KeyS': moveBackward = false; break;
            case 'ArrowRight':
            case 'KeyD': moveRight = false; break;
            case 'Space':
                if (velocity.y > 0) {
                    velocity.y *= 0.25; // Variable jump height: cut vertical momentum sharply for realism
                }
                break;
        }
    };

    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('keyup', onKeyUp);

    // Raycaster for checking what we stand on
    raycaster = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, -1, 0), 0, 10);

    // Renderer
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    renderer.setPixelRatio(window.devicePixelRatio);
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.shadowMap.enabled = true; // Enable shadow mapping
    renderer.shadowMap.type = THREE.PCFSoftShadowMap; // Softer shadows
    document.body.appendChild(renderer.domElement); // dynamically attach

    window.addEventListener('resize', onWindowResize);

    // Load level based on save/skin
    initLevel(currentLevel);
}

function initLevel(levelIndex) {
    // 1. Reset Arrays & Scene
    objects.forEach(obj => scene.remove(obj));
    objects.length = 0;

    typeLevelText("Level " + (levelIndex + 1), levelIndicator);
    if (levelDisplay) levelDisplay.innerText = 'Level: ' + (levelIndex + 1);

    // 2. Build Blocks (Realistic Colors)
    const levelData = levels[levelIndex];

    // Create realistic materials (Darker, more natural tones)
    const grassMat = new THREE.MeshStandardMaterial({ color: 0x3b5e2b, roughness: 0.9, metalness: 0.05 }); // Deep Natural Green
    const dirtMat = new THREE.MeshStandardMaterial({ color: 0x4a3219, roughness: 1.0, metalness: 0.0 }); // Deep Brown
    const stoneMat = new THREE.MeshStandardMaterial({ color: 0x666666, roughness: 0.8, metalness: 0.2 }); // Rocky Grey

    levelData.forEach(block => {
        const geometry = new THREE.BoxGeometry(block.w, block.h, block.d);
        const mesh = new THREE.Mesh(geometry, stoneMat); // Default to stone

        if (block.type === 'start') {
            mesh.material = new THREE.MeshStandardMaterial({ color: 0x2196F3, roughness: 0.5 }); // Blue pad
        } else if (block.type === 'goal') {
            mesh.material = new THREE.MeshStandardMaterial({ color: 0xFFEB3B, emissive: 0xFFC107, emissiveIntensity: 0.2 }); // Gold pad
        } else if (block.type === 'lava') {
            mesh.material = new THREE.MeshStandardMaterial({ color: 0xff4757, emissive: 0xff0000, emissiveIntensity: 0.5 });
        } else {
            // Realistic block (Grass top, dirt bottom pseudo-look using stacked meshes - simplified here as just Grass for aesthetic)
            mesh.material = grassMat;
        }

        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.position.set(block.x, block.y, block.z);
        mesh.userData = { type: block.type };
        scene.add(mesh);
        objects.push(mesh);

        if (block.type === 'start') {
            // Place player precisely onto the start
            playerGroup.position.set(block.x, block.y + 5, block.z);
            velocity.set(0, 0, 0);
            rotY = 0;
            rotX = 0;
        }
    });

    // Ambient stars or particles in background
    addStars();
}

function addStars() {
    // remove old stars
    const oldStars = scene.getObjectByName('stars');
    if (oldStars) scene.remove(oldStars);

    const starGeo = new THREE.BufferGeometry();
    const starCount = 1000;
    const posArray = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount * 3; i++) {
        posArray[i] = (Math.random() - 0.5) * 500;
    }
    starGeo.setAttribute('position', new THREE.BufferAttribute(posArray, 3));
    const starMat = new THREE.PointsMaterial({ color: 0xffffff, size: 0.5 });
    const starMesh = new THREE.Points(starGeo, starMat);
    starMesh.name = 'stars';
    // Sky is more realistic: later afternoon or slightly overcast
    scene.background = new THREE.Color( 0x6ca6cd ); // More natural sky blue
    scene.fog = new THREE.FogExp2( 0x6ca6cd, 0.008 ); // Exponential fog for a realistic atmospheric haze
    scene.add(starMesh);
}

function onWindowResize() {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
}

function triggerDeath() {
    if (gameState === 'dead') return;
    gameState = 'dead';
    deathCount++;
    localStorage.setItem('zyn_deaths', deathCount);
    if (deathDisplay) deathDisplay.innerText = 'Deaths: ' + deathCount;
    document.exitPointerLock();
    deathScreen.classList.remove('hidden');
}

function triggerWin() {
    if (gameState === 'win') return;
    gameState = 'win';
    document.exitPointerLock();
    winScreen.classList.remove('hidden');
}

function animate() {
    requestAnimationFrame(animate);
    const time = performance.now();

    if (isPointerLocked === true || (isMobile && gameState === 'playing')) {
        const delta = ( time - prevTime ) / 1000;

        // Player physics (Advanced Parkour Movement)
        const isGrounded = velocity.y === 0 && canJump;
        
        // No sliding on ground
        if (isGrounded) {
            const stopFriction = 25.0; // High friction
            velocity.x -= velocity.x * stopFriction * delta; 
            velocity.z -= velocity.z * stopFriction * delta;
            
            if (!moveForward && !moveBackward && !moveLeft && !moveRight) {
                // Hard clamp to 0 to eliminate any residual sliding when no keys are pressed
                velocity.x = 0;
                velocity.z = 0;
            }
        } else {
            const airFriction = 0.5; // Low friction in air to preserve momentum
            velocity.x -= velocity.x * airFriction * delta; 
            velocity.z -= velocity.z * airFriction * delta;
        }

        velocity.y -= 250.0 * delta; // Heavy, realistic gravity feeling

        // Local input movement
        direction.z = Number(moveForward) - Number(moveBackward);
        direction.x = Number(moveRight) - Number(moveLeft);
        direction.normalize();

        // Calculate world direction based on character's rotation (rotY)
        const moveVec = new THREE.Vector3(direction.x, 0, -direction.z);
        moveVec.applyAxisAngle(new THREE.Vector3(0, 1, 0), rotY); // apply yaw

        // Apply smooth but explosive acceleration
        const accelerationForce = isGrounded ? 450.0 : 150.0; // Less air strafing power, explosive ground start

        if (moveForward || moveBackward || moveLeft || moveRight) {
            velocity.x += moveVec.x * accelerationForce * delta;
            velocity.z += moveVec.z * accelerationForce * delta;
        }

        // Clamp maximum horizontal speed to prevent infinite acceleration from high force
        const maxSpeed = 35.0;
        const currentSpeed = Math.sqrt(velocity.x * velocity.x + velocity.z * velocity.z);
        if (currentSpeed > maxSpeed) {
            const ratio = maxSpeed / currentSpeed;
            velocity.x *= ratio;
            velocity.z *= ratio;
        }

        // --- Collision Check (Floor Only) ---
        // Raycast from the center of the player downwards
        raycaster.ray.origin.copy(playerGroup.position);
        raycaster.ray.origin.y += 0.5; // Start from waist level 

        // Ray length
        const fallDist = Math.max(1.0, Math.abs(velocity.y * delta));
        raycaster.far = fallDist;

        const intersections = raycaster.intersectObjects(objects, false);
        const onObject = intersections.length > 0;

        if (onObject === true && velocity.y <= 0) { // Only collide if falling down
            const hit = intersections[0].object;
            const blockType = hit.userData.type;

            if (blockType === 'lava') {
                triggerDeath();
            } else if (blockType === 'goal') {
                triggerWin();
            } else {
                velocity.y = 0; // Stop falling
                canJump = true;
                coyoteTimeCounter = COYOTE_TIME; // We are on solid ground
                playerGroup.position.y = hit.position.y + (hit.geometry.parameters.height / 2);
            }
        } else {
            coyoteTimeCounter -= delta; // Tick down grace period in the air
        }

        jumpBufferCounter -= delta; // Tick down buffer

        // Advanced Jump Execution
        if (jumpBufferCounter > 0 && coyoteTimeCounter > 0) {
            playJumpSound();
            velocity.y = 70.0; // Punchy, strong initial burst to counteract the heavier gravity
            coyoteTimeCounter = 0;
            jumpBufferCounter = 0;
            canJump = false;

            // Trigger Front Flip!
            isFlipping = true;
            flipAngle = 0;
            flipSpeed = 10.0; // Flip 10 radians per second
        }

        // Apply velocities to player Group
        playerGroup.position.x += velocity.x * delta;
        playerGroup.position.z += velocity.z * delta;
        playerGroup.position.y += velocity.y * delta;

        // Update character rotation
        playerGroup.rotation.y = rotY;

        // Third-Person Camera Logic
        // Camera distance behind player
        const camDist = 8;
        const camHeight = 3;

        // Calculate camera offset
        const camOffset = new THREE.Vector3(
            Math.sin(rotY) * Math.cos(rotX) * camDist,
            Math.sin(-rotX) * camDist + camHeight,
            Math.cos(rotY) * Math.cos(rotX) * camDist
        );

        camera.position.copy(playerGroup.position).add(camOffset);

        // Look at the player's head area
        const targetFocus = playerGroup.position.clone();
        targetFocus.y += 2.0;
        camera.lookAt(targetFocus);

        // --- Character Animation Code ---

        // Calculate ground speed (XZ plane only to ignore falling)
        const groundSpeed = Math.sqrt(velocity.x * velocity.x + velocity.z * velocity.z);

        if (groundSpeed > 0.5 && velocity.y === 0) {
            // Player is running on the ground
            walkTime += groundSpeed * delta * 0.15; // Speed of animation scales with movement

            // Swing arms and legs opposite each other using sine wave
            const swingDist = Math.sin(walkTime) * 1.0;

            leftLeg.rotation.x = swingDist;
            rightLeg.rotation.x = -swingDist;
            leftArm.rotation.x = -swingDist; // Arm swings opposite to leg
            rightArm.rotation.x = swingDist;

            // Add a slight bounce to the whole player group while running
            const bounce = Math.abs(Math.sin(walkTime * 2)) * 0.15;
            playerGroup.position.y += bounce; // Adds visual bounce

        } else {
            // Idle or in mid-air -> Reset limb rotations to default straight down
            walkTime = 0;
            leftLeg.rotation.x = THREE.MathUtils.lerp(leftLeg.rotation.x, 0, 10 * delta);
            rightLeg.rotation.x = THREE.MathUtils.lerp(rightLeg.rotation.x, 0, 10 * delta);
            leftArm.rotation.x = THREE.MathUtils.lerp(leftArm.rotation.x, 0, 10 * delta);
            rightArm.rotation.x = THREE.MathUtils.lerp(rightArm.rotation.x, 0, 10 * delta);

            // If in mid-air (falling/jumping) splay legs slightly
            if (velocity.y !== 0) {
                leftLeg.rotation.z = THREE.MathUtils.lerp(leftLeg.rotation.z, 0.2, 5 * delta);
                rightLeg.rotation.z = THREE.MathUtils.lerp(rightLeg.rotation.z, -0.2, 5 * delta);
                leftArm.rotation.z = THREE.MathUtils.lerp(leftArm.rotation.z, 0.5, 5 * delta);
                rightArm.rotation.z = THREE.MathUtils.lerp(rightArm.rotation.z, -0.5, 5 * delta);
            } else {
                leftLeg.rotation.z = THREE.MathUtils.lerp(leftLeg.rotation.z, 0, 10 * delta);
                rightLeg.rotation.z = THREE.MathUtils.lerp(rightLeg.rotation.z, 0, 10 * delta);
                leftArm.rotation.z = THREE.MathUtils.lerp(leftArm.rotation.z, 0, 10 * delta);
                rightArm.rotation.z = THREE.MathUtils.lerp(rightArm.rotation.z, 0, 10 * delta);
            }
        }

        // Execute Flip Animation
        if (!isGrounded && isFlipping) {
            flipAngle -= delta * flipSpeed; // Pitch forward (Negative X)
            if (flipAngle <= -Math.PI * 2) {
                flipAngle = 0;
                isFlipping = false;
            }
            // Optional: tuck arms and legs when flipping
            leftLeg.rotation.x = THREE.MathUtils.lerp(leftLeg.rotation.x, -1.0, 15 * delta);
            rightLeg.rotation.x = THREE.MathUtils.lerp(rightLeg.rotation.x, -1.0, 15 * delta);
            leftArm.rotation.x = THREE.MathUtils.lerp(leftArm.rotation.x, 1.5, 15 * delta);
            rightArm.rotation.x = THREE.MathUtils.lerp(rightArm.rotation.x, 1.5, 15 * delta);
        } else if (isGrounded) {
            flipAngle = 0;
            isFlipping = false;
        }

        characterMeshGroup.rotation.x = flipAngle;

        // Void Death Check
        if (playerGroup.position.y < -50) {
            triggerDeath();
        }
    }

    prevTime = time;
    renderer.render(scene, camera);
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
