"""Build the suit mesh for the isolated 3D study. Requires Python 3.10+ and numpy."""
import argparse
import hashlib
import json
from pathlib import Path
from urllib.request import urlopen
import numpy as np

FILES = {
    'targets/macrodetails/caucasian-female-young.target': '118379f6e8ba9266247fdb8788a20e1df40a239f97ced0b9905bcbcc74f6e820',
    'targets/macrodetails/universal-female-young-maxmuscle-averageweight.target': '2e56b09b44a8497b927585447fdaac5ea7293521d1f3a3df1059495873c53f4e',
    '3dobjs/base.obj': '8e761e6624b8f54536409135d1636da63b32486a90d4897f84e121d144f6fb4c',
    'rigs/default.mhskel': '99f179bce0aa850b45d4191a1d0d234c5851f881c057439470ded3bddf729a24',
    'rigs/default_weights.mhw': '0f3641d651ae3d00ad6b4ccee43142edb109d3bd909d27d9e4139ef1beed8625',
    'targets/macrodetails/caucasian-male-young.target': '70e228ba7164737dae664454394536fc5935fa48d333c1a97d77e2dc6eacc5f5',
    'targets/macrodetails/universal-male-young-maxmuscle-averageweight.target': 'c171ff9cc95e96273beb3e3b1969a01988c2d4982ebc6fe04bf81cf72ee3b295',
}
URL = 'https://raw.githubusercontent.com/makehumancommunity/makehuman/master/makehuman/data/'
OUTPUT = Path(__file__).resolve().parents[1] / 'src/studio/mesh'
BONES = ['hips','waist','chest','neck','head']
for side in ('L','R'):
    BONES.extend(part + side for part in ('thigh','shin','arm','forearm','hand'))


def sources(folder):
    folder.mkdir(exist_ok=True, parents=True)
    for name, digest in FILES.items():
        path = folder / Path(name).name
        data = path.read_bytes() if path.exists() else urlopen(URL + name, timeout=30).read()
        if hashlib.sha256(data).hexdigest() != digest:
            raise ValueError(f'Check upstream version before rebuilding {name}')
        if not path.exists():
            path.write_bytes(data)
        yield path


def group(name):
    side = name[-1]
    if name.startswith('upperleg'): return 'thigh' + side
    if name.startswith(('lowerleg','foot','toe')): return 'shin' + side
    if name.startswith('upperarm'): return 'arm' + side
    if name.startswith('lowerarm'): return 'forearm' + side
    if name.startswith(('wrist','finger','metacarpal')): return 'hand' + side
    if name.startswith(('pelvis','root','spine05')): return 'hips'
    if name.startswith(('spine04','spine03')): return 'waist'
    if name.startswith(('spine','clavicle','shoulder','breast')): return 'chest'
    if name.startswith(('neck01','neck02')): return 'neck'
    return 'head'


def build(folder):
    female, muscle, obj, skeleton, weights, adult, build = sources(folder)
    lines = obj.read_text(encoding='utf8').splitlines()
    points = np.array([list(map(float, s.split()[1:])) for s in lines if s.startswith('v ')])
    base = points.copy()
    for morph, fraction in [(adult,1), (build,.91)]:
        offsets = np.loadtxt(morph)
        points[offsets[:,0].astype(int)] += fraction * offsets[:,1:]
    points *= .1  # decimetres -> metres
    rig = json.loads(skeleton.read_bytes())
    def joint(name, end='head'):
        return points[rig['joints'][rig['bones'][name][end]]].mean(axis=0)
    anchors = {key: joint(name) for key,name in zip(BONES,
        ['spine05','spine04','spine02','neck01','head'])}
    for side in ('L','R'):
        for part, source in [('thigh','upperleg01'),('shin','lowerleg01'),('ankle','foot'),
                             ('arm','upperarm01'),('forearm','lowerarm01'),('hand','wrist'),
                             ('finger','finger3-1')]:
            anchors[part+side] = joint(source+'.'+side)
    w = np.zeros((len(points),len(BONES)))
    for key, pairs in json.loads(weights.read_bytes())['weights'].items():
        for i,value in pairs:
            w[i,BONES.index(group(key))] += value
    triangles = []
    for line in lines[lines.index('g body')+1:]:
        if line.startswith('g '): break
        if not line.startswith('f '): continue
        face = [int(p.split('/')[0])-1 for p in line.split()[1:]]
        if points[face,1].min() < anchors['ankleL'][1] - .004: continue
        for i in range(2,len(face)):
            triangles.append((face[0],face[i-1],face[i]))
    ids, index = np.unique(np.array(triangles).ravel(),return_inverse=True)
    xyz = points[ids]
    # Smooth the fabric across small anatomical indentations, keeping hands and face.
    edges = index.reshape(-1,3)
    a = edges.ravel()
    b = np.roll(edges,-1,axis=1).ravel()
    area = (xyz[:,1]<.69) & (abs(xyz[:,0])<.33)
    for _ in range(5):
        neighbours = np.zeros_like(xyz)
        np.add.at(neighbours,a,xyz[b])
        xyz[area] += .35 * (neighbours[area]/np.bincount(a)[area,None]-xyz[area])
    # Compress the glove fingers toward the palm axis.
    for side in ('L','R'):
        wrist = anchors['hand'+side]
        axis = anchors['finger'+side]-wrist
        axis /= np.linalg.norm(axis)
        along = (xyz-wrist) @ axis
        blend = np.clip((along-.018)/.10,0,1)*w[ids,BONES.index('hand'+side)]
        xyz += (wrist + along[:,None]*axis - xyz)*blend[:,None]*.32
    bone_ids = np.argsort(-w[ids],axis=1,kind='stable')[:,:4]
    influence = np.take_along_axis(w[ids],bone_ids,axis=1)
    assert np.min(influence.sum(axis=1)) > .90
    influence /= influence.sum(axis=1,keepdims=True)
    OUTPUT.mkdir(exist_ok=True,parents=True)
    # Retarget the female mesh onto the same skeleton, preserving joint centres.
    # The two surfaces share topology, fabric coordinates and skin weights.
    points = base
    for morph, fraction in [(female, 1), (muscle, .81)]:
        offsets = np.loadtxt(morph)
        points[offsets[:,0].astype(int)] += fraction * offsets[:,1:]
    points *= .1
    female_bones = [joint(name) for name in ['spine05','spine04','spine02','neck01','head']]
    for side in ('L', 'R'):
        female_bones.extend(joint(part+'.'+side) for part in
            ('upperleg01','lowerleg01','upperarm01','lowerarm01','wrist'))
    shift = np.array([anchors[k] for k in BONES]) - np.array(female_bones)
    woman = points[ids] + (shift[bone_ids] * influence[:,:,None]).sum(axis=1)
    # Keep blade and glove attachments coincident with the shared animation.
    blend = np.clip((xyz[:,1]+.64)/.16,0,1) * np.clip((.65-abs(xyz[:,0]))/.15,0,1)
    for _ in range(5):
        neighbours = np.zeros_like(woman)
        np.add.at(neighbours,a,woman[b])
        woman[area] += .35 * (neighbours[area]/np.bincount(a)[area,None]-woman[area])
    delta = (woman - xyz)*blend[:,None]
    assert np.abs(delta).max() < .12
    data = b''.join([xyz.astype('<f4').tobytes(), bone_ids.astype('u1').tobytes(),
                     np.rint(influence*255).astype('u1').tobytes(),index.astype('<u2').tobytes(),
                     np.rint(delta*10000).astype('<i2').tobytes()])
    (OUTPUT/'suit.bin').write_bytes(data)
    meta = dict(vertices=len(ids), indices=len(index), bones=BONES, anchors={k:v.round(6).tolist() for k,v in anchors.items()})
    (OUTPUT/'suit.json').write_text(json.dumps(meta,indent=2)+'\n', encoding='utf8')
    print(f'{len(ids)} vertices, {len(triangles)} triangles, {len(data)} bytes')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('cache', type=Path)
    build(parser.parse_args().cache)
