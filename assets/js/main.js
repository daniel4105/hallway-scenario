import * as THREE from 'three';
import Stats from 'three/addons/libs/stats.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { Octree } from 'three/addons/math/Octree.js';
import { OctreeHelper } from 'three/addons/helpers/OctreeHelper.js';
import { Capsule } from 'three/addons/math/Capsule.js';
import { GUI } from 'three/addons/libs/lil-gui.module.min.js';

const clock = new THREE.Clock();
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x1a1a2e);
scene.fog = new THREE.Fog(0x1a1a2e, 0, 30);

const camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.1, 1000);
camera.rotation.order = 'YXZ';

const fillLight = new THREE.HemisphereLight(0xffeedd, 0x222222, 1.0);
fillLight.position.set(2, 1, 1);
scene.add(fillLight);

const directionalLight = new THREE.DirectionalLight(0xffffff, 1.5);
directionalLight.position.set(-5, 25, -1);
directionalLight.castShadow = false;
scene.add(directionalLight);

const container = document.getElementById('container');

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setAnimationLoop(animate);
renderer.shadowMap.enabled = false;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
container.appendChild(renderer.domElement);

const stats = new Stats();
stats.domElement.style.position = 'absolute';
stats.domElement.style.top = '0px';
container.appendChild(stats.domElement);

const GRAVITY = 30;
const NUM_SPHERES = 20;
const SPHERE_RADIUS = 0.2;
const STEPS_PER_FRAME = 3;

const pyramidGeometry = new THREE.ConeGeometry(SPHERE_RADIUS, SPHERE_RADIUS * 2, 4);
const pyramidMaterial = new THREE.MeshLambertMaterial({ color: 0xff6633 });
const spheres = [];
let sphereIdx = 0;

for (let i = 0; i < NUM_SPHERES; i++) {
    const sphere = new THREE.Mesh(pyramidGeometry, pyramidMaterial);
    sphere.castShadow = false;
    sphere.receiveShadow = false;
    sphere.frustumCulled = true;
    scene.add(sphere);
    spheres.push({
        mesh: sphere,
        collider: new THREE.Sphere(new THREE.Vector3(0, -100, 0), SPHERE_RADIUS),
        velocity: new THREE.Vector3()
    });
}

const worldOctree = new Octree();
const playerCollider = new Capsule(
    new THREE.Vector3(0, 10, 0),
    new THREE.Vector3(0, 11, 0),
    0.35
);
const playerVelocity = new THREE.Vector3();
const playerDirection = new THREE.Vector3();

let playerOnFloor = false;
let mouseTime = 0;
const keyStates = {};

const vector1 = new THREE.Vector3();
const vector2 = new THREE.Vector3();
const vector3 = new THREE.Vector3();

document.addEventListener('keydown', (e) => { keyStates[e.code] = true; });
document.addEventListener('keyup', (e) => { keyStates[e.code] = false; });

// --- Personaje 3D ---
let mixer = null;
let character = null;
let currentAction = null;
const actions = {};
const fbxLoader = new FBXLoader();
const CHARACTER_SCALE = 0.01;

fbxLoader.load('./assets/models/fbx/Character.fbx', (fbx) => {
    character = fbx;
    character.scale.setScalar(CHARACTER_SCALE);
    character.rotation.y = 0;
    character.castShadow = false;
    scene.add(character);

    mixer = new THREE.AnimationMixer(character);

    const animFiles = {
        idle:    'Idle.fbx',
        run:     'Run.fbx',
        runback: 'RunBack.fbx',
        jump:    'Jump.fbx',
        falling: 'Falling.fbx',
        throw:   'Throw.fbx',
    };

    let loaded = 0;
    const total = Object.keys(animFiles).length;

    for (const [name, file] of Object.entries(animFiles)) {
        fbxLoader.load(`./assets/models/fbx/${file}`, (anim) => {
            const clip = anim.animations[0];
            const action = mixer.clipAction(clip);
            actions[name] = action;
            loaded++;
            if (loaded === total) playAction('idle');
        });
    }
});

function playAction(name, once = false) {
    if (!actions[name] || currentAction === actions[name]) return;
    const prev = currentAction;
    currentAction = actions[name];
    if (prev) {
        currentAction.reset().crossFadeFrom(prev, 0.2, true).play();
    } else {
        currentAction.reset().play();
    }
    if (once) {
        currentAction.setLoop(THREE.LoopOnce, 1);
        currentAction.clampWhenFinished = true;
    }
}

// --- Cámara tercera persona ---
const cameraOffset = new THREE.Vector3(0, 2, -4);
const cameraTarget = new THREE.Vector3();
const raycaster = new THREE.Raycaster();
let sceneMeshes = [];

function updateCamera() {
    if (!character) return;

    const offset = cameraOffset.clone().applyEuler(new THREE.Euler(0, character.rotation.y, 0));
    const desiredPos = character.position.clone().add(offset);
    desiredPos.y = Math.max(desiredPos.y, character.position.y + 0.5);

    const headPos = character.position.clone().add(new THREE.Vector3(0, 1, 0));
    const dir = desiredPos.clone().sub(headPos).normalize();
    const dist = headPos.distanceTo(desiredPos);

    raycaster.set(headPos, dir);
    raycaster.far = dist;

    const hits = raycaster.intersectObjects(sceneMeshes, false);

    if (hits.length > 0) {
        camera.position.copy(hits[0].point).addScaledVector(dir, -0.2);
    } else {
        camera.position.lerp(desiredPos, 0.1);
    }

    cameraTarget.copy(character.position).add(new THREE.Vector3(0, 1, 0));
    camera.lookAt(cameraTarget);
}

// --- UI ---
let gameReady = false;
const blocker = document.getElementById('blocker');
const instructions = document.getElementById('instructions');

instructions.addEventListener('click', () => {
    if (gameReady) document.body.requestPointerLock();
});

document.addEventListener('pointerlockchange', () => {
    if (document.pointerLockElement === document.body) {
        blocker.style.display = 'none';
    } else {
        blocker.style.display = 'flex';
    }
});

container.addEventListener('mousedown', () => {
    if (document.pointerLockElement === document.body) mouseTime = performance.now();
});

document.addEventListener('mouseup', () => {
    if (document.pointerLockElement === document.body) {
        throwBall();
        playAction('throw', true);
        setTimeout(() => playAction('idle'), 800);
    }
});

document.body.addEventListener('mousemove', (event) => {
    if (document.pointerLockElement === document.body && character) {
        character.rotation.y -= event.movementX / 500;
    }
});

window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
});

// --- Lanzar pirámide ---
function throwBall() {
    const sphere = spheres[sphereIdx];
    camera.getWorldDirection(playerDirection);
    sphere.collider.center.copy(playerCollider.end).addScaledVector(playerDirection, playerCollider.radius * 1.5);
    const impulse = 15 + 30 * (1 - Math.exp((mouseTime - performance.now()) * 0.001));
    sphere.velocity.copy(playerDirection).multiplyScalar(impulse);
    sphere.velocity.addScaledVector(playerVelocity, 2);
    sphereIdx = (sphereIdx + 1) % spheres.length;
}

// --- Colisiones ---
function playerCollisions() {
    const result = worldOctree.capsuleIntersect(playerCollider);
    playerOnFloor = false;
    if (result) {
        playerOnFloor = result.normal.y >= 0.15;
        if (!playerOnFloor) playerVelocity.addScaledVector(result.normal, -result.normal.dot(playerVelocity));
        if (result.depth >= 1e-10) playerCollider.translate(result.normal.multiplyScalar(result.depth));
    }
}

function updatePlayer(deltaTime) {
    let damping = Math.exp(-4 * deltaTime) - 1;
    if (!playerOnFloor) {
        playerVelocity.y -= GRAVITY * deltaTime;
        damping *= 0.1;
    }
    playerVelocity.addScaledVector(playerVelocity, damping);
    playerCollider.translate(playerVelocity.clone().multiplyScalar(deltaTime));
    playerCollisions();
    if (character) character.position.copy(playerCollider.start);
}

function playerSphereCollision(sphere) {
    const center = vector1.addVectors(playerCollider.start, playerCollider.end).multiplyScalar(0.5);
    const sphere_center = sphere.collider.center;
    const r = playerCollider.radius + sphere.collider.radius;
    const r2 = r * r;
    for (const point of [playerCollider.start, playerCollider.end, center]) {
        const d2 = point.distanceToSquared(sphere_center);
        if (d2 < r2) {
            const normal = vector1.subVectors(point, sphere_center).normalize();
            const v1 = vector2.copy(normal).multiplyScalar(normal.dot(playerVelocity));
            const v2 = vector3.copy(normal).multiplyScalar(normal.dot(sphere.velocity));
            playerVelocity.add(v2).sub(v1);
            sphere.velocity.add(v1).sub(v2);
            sphere_center.addScaledVector(normal, -(r - Math.sqrt(d2)) / 2);
        }
    }
}

function spheresCollisions() {
    for (let i = 0; i < spheres.length; i++) {
        const s1 = spheres[i];
        for (let j = i + 1; j < spheres.length; j++) {
            const s2 = spheres[j];
            const d2 = s1.collider.center.distanceToSquared(s2.collider.center);
            const r = s1.collider.radius + s2.collider.radius;
            const r2 = r * r;
            if (d2 < r2) {
                const normal = vector1.subVectors(s1.collider.center, s2.collider.center).normalize();
                const v1 = vector2.copy(normal).multiplyScalar(normal.dot(s1.velocity));
                const v2 = vector3.copy(normal).multiplyScalar(normal.dot(s2.velocity));
                s1.velocity.add(v2).sub(v1);
                s2.velocity.add(v1).sub(v2);
                const d = (r - Math.sqrt(d2)) / 2;
                s1.collider.center.addScaledVector(normal, d);
                s2.collider.center.addScaledVector(normal, -d);
            }
        }
    }
}

function updateSpheres(deltaTime) {
    spheres.forEach(sphere => {
        sphere.collider.center.addScaledVector(sphere.velocity, deltaTime);
        const result = worldOctree.sphereIntersect(sphere.collider);
        if (result) {
            sphere.velocity.addScaledVector(result.normal, -result.normal.dot(sphere.velocity) * 1.5);
            sphere.collider.center.add(result.normal.multiplyScalar(result.depth));
        } else {
            sphere.velocity.y -= GRAVITY * deltaTime;
        }
        sphere.velocity.addScaledVector(sphere.velocity, Math.exp(-1.5 * deltaTime) - 1);
        playerSphereCollision(sphere);
    });
    spheresCollisions();
    for (const sphere of spheres) sphere.mesh.position.copy(sphere.collider.center);
}

// --- Controles ---
function getForwardVector() {
    if (!character) return playerDirection.set(0, 0, 1);
    return new THREE.Vector3(
        Math.sin(character.rotation.y),
        0,
        Math.cos(character.rotation.y)
    ).normalize();
}

function getSideVector() {
    const forward = getForwardVector();
    return new THREE.Vector3(-forward.z, 0, forward.x);
}

function controls(deltaTime) {
    const speedDelta = deltaTime * (playerOnFloor ? 25 : 8);
    const isMovingForward = keyStates['KeyW'];
    const isMovingBack = keyStates['KeyS'];
    const isMovingSide = keyStates['KeyA'] || keyStates['KeyD'];

    if (keyStates['KeyW']) playerVelocity.add(getForwardVector().multiplyScalar(speedDelta));
    if (keyStates['KeyS']) playerVelocity.add(getForwardVector().multiplyScalar(-speedDelta));
    if (keyStates['KeyA']) playerVelocity.add(getSideVector().multiplyScalar(-speedDelta));
    if (keyStates['KeyD']) playerVelocity.add(getSideVector().multiplyScalar(speedDelta));
    if (playerOnFloor && keyStates['Space']) playerVelocity.y = 15;

    if (mixer) {
        if (!playerOnFloor && playerVelocity.y < -2) {
            playAction('falling');
        } else if (!playerOnFloor && playerVelocity.y > 0) {
            playAction('jump');
        } else if (isMovingBack && playerOnFloor) {
            playAction('runback');
        } else if ((isMovingForward || isMovingSide) && playerOnFloor) {
            playAction('run');
        } else if (playerOnFloor && currentAction !== actions['throw']) {
            playAction('idle');
        }
    }
}

// --- Loader del escenario ---
const loader = new GLTFLoader().setPath('./assets/models/');

loader.load(
    'cinema.glb',
    (gltf) => {
        gltf.scene.scale.set(1, 1, 1);
        scene.add(gltf.scene);
        worldOctree.fromGraphNode(gltf.scene);

        gltf.scene.traverse(child => {
            if (child.isMesh) {
                child.castShadow = false;
                child.receiveShadow = false;
                if (child.material.map) child.material.map.anisotropy = 1;
                sceneMeshes.push(child); // ← para raycast de cámara
            }
        });

        const helper = new OctreeHelper(worldOctree);
        helper.visible = false;
        scene.add(helper);

        const gui = new GUI({ width: 200 });
        gui.add({ debug: false }, 'debug').onChange(value => { helper.visible = value; });

        gameReady = true;
        instructions.innerHTML = `
            <p><strong>Clic para jugar</strong></p>
            <p>WASD — Moverse<br>Ratón — Girar<br>Espacio — Saltar<br>Clic — Lanzar pirámide</p>
        `;
    },
    (xhr) => {
        const pct = Math.round(xhr.loaded / xhr.total * 100);
        instructions.innerHTML = `<p>Cargando... ${pct}%</p>`;
    },
    (error) => {
        instructions.innerHTML = `<p>Error al cargar el modelo</p>`;
        console.error(error);
    }
);

// --- Teleport si cae fuera ---
function teleportPlayerIfOob() {
    if (camera.position.y <= -50) {
        playerCollider.start.set(0, 10, 0);
        playerCollider.end.set(0, 11, 0);
        playerCollider.radius = 0.35;
        camera.rotation.set(0, 0, 0);
        if (character) character.position.copy(playerCollider.start);
    }
}

// --- Loop principal ---
function animate() {
    const deltaTime = Math.min(0.05, clock.getDelta()) / STEPS_PER_FRAME;

    if (mixer) mixer.update(deltaTime * STEPS_PER_FRAME);

    for (let i = 0; i < STEPS_PER_FRAME; i++) {
        controls(deltaTime);
        updatePlayer(deltaTime);
        updateSpheres(deltaTime);
        teleportPlayerIfOob();
    }

    updateCamera();
    renderer.render(scene, camera);
    stats.update();
}