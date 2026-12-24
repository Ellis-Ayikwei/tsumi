import 'dart:math';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:tsumi_kit/tsumi_kit.dart';

import '../draft.dart';
import '../widgets/errand_types.dart';
import 'topup_sheet.dart';

// One tap fills the title for the most common errands of each type.
const _titleSuggestions = {
  'delivery': ['Deliver a parcel', 'Send documents', 'Deliver food'],
  'pickup': ['Pick up a package', 'Collect an item from a shop', 'Pick up from the post office'],
  'shopping': ['Buy groceries', 'Buy medicine', 'Refill my gas cylinder'],
  'custom': ['Queue for me', 'Pay a bill for me', 'Drop off my laundry'],
};

const _titleHints = {
  'delivery': 'Deliver a parcel to my sister',
  'pickup': 'Pick up my laptop from the repair shop',
  'shopping': 'Buy groceries at Makola',
  'custom': 'Queue at the passport office',
};

/// Three short steps in one bottom sheet. Returns the new errand's id.
Future<String?> showNewErrandSheet(BuildContext context, {String? initialType}) async {
  final saved = await DraftStore.load();
  final draft = saved != null && (initialType == null || saved.errandType == initialType)
      ? saved
      : ErrandDraft.fresh(initialType ?? 'delivery', lastDropoff: await DraftStore.lastDropoff());
  if (!context.mounted) return null;
  return showTsumiSheet<String>(context, builder: (_) => _NewErrandBody(draft: draft));
}

class _NewErrandBody extends ConsumerStatefulWidget {
  const _NewErrandBody({required this.draft});

  final ErrandDraft draft;

  @override
  ConsumerState<_NewErrandBody> createState() => _NewErrandBodyState();
}

class _NewErrandBodyState extends ConsumerState<_NewErrandBody> {
  late final ErrandDraft _draft = widget.draft;
  late final _title = TextEditingController(text: _draft.title);
  late final _notes = TextEditingController(text: _draft.description);
  // Controllers and focus per stop id, so typed text follows its stop when the route is reordered.
  final _stopFields = <String,
      ({TextEditingController address, TextEditingController note, FocusNode addressFocus, FocusNode noteFocus})>{};
  final _openNotes = <String>{};
  String? _stopErrorId;
  String? _stopError;
  late final _price = TextEditingController(text: _draft.price);
  int _step = 0;
  bool _busy = false;
  String? _error;
  int? _shortfall;

  @override
  void initState() {
    super.initState();
    for (final c in [_title, _notes, _price]) {
      c.addListener(_sync);
    }
    _draft.stops.forEach(_bindStop);
  }

  void _bindStop(DraftStop stop) {
    final address = TextEditingController(text: stop.address);
    final note = TextEditingController(text: stop.note);
    void changed() {
      // Listeners also fire when only the cursor moves; the error stays until the text changes.
      if (_stopErrorId == stop.id && (stop.address != address.text || stop.note != note.text)) _stopErrorId = null;
      stop
        ..address = address.text
        ..note = note.text;
      _sync();
    }

    address.addListener(changed);
    note.addListener(changed);
    _stopFields[stop.id] = (address: address, note: note, addressFocus: FocusNode(), noteFocus: FocusNode());
  }

  void _addStop() {
    // A new stop goes before the final destination, like adding a stop on the way.
    final stop = DraftStop(kind: 'dropoff', added: true);
    _draft.stops.insert(_draft.stops.length - 1, stop);
    _bindStop(stop);
    _sync();
  }

  void _removeStop(DraftStop stop) {
    _draft.stops.remove(stop);
    final fields = _stopFields.remove(stop.id)!;
    // Its fields are still mounted until the next frame.
    WidgetsBinding.instance.addPostFrameCallback((_) {
      fields.address.dispose();
      fields.note.dispose();
      fields.addressFocus.dispose();
      fields.noteFocus.dispose();
    });
    _sync();
  }

  void _moveStop(int index, int by) {
    final stop = _draft.stops.removeAt(index);
    _draft.stops.insert(index + by, stop);
    _sync();
  }

  void _continue() {
    // A note without an address would be dropped with its stop.
    final orphan = _step == 1
        ? _draft.stops.where((s) => s.address.trim().isEmpty && s.note.trim().isNotEmpty).firstOrNull
        : null;
    if (orphan != null) {
      _showStopError(orphan, 'Add an address for this stop, or clear its note.');
      return;
    }
    FocusScope.of(context).unfocus();
    setState(() => _step++);
  }

  void _showStopError(DraftStop stop, String message) {
    setState(() {
      _step = 1;
      _stopErrorId = stop.id;
      _stopError = message;
    });
    // Focusing the field scrolls the sheet to the stop that needs fixing.
    WidgetsBinding.instance.addPostFrameCallback((_) => _stopFields[stop.id]?.addressFocus.requestFocus());
  }

  void _sync() {
    _draft
      ..title = _title.text
      ..description = _notes.text
      ..price = _price.text;
    DraftStore.save(_draft);
    setState(() {});
  }

  @override
  void dispose() {
    for (final c in [_title, _notes, _price]) {
      c.dispose();
    }
    for (final fields in _stopFields.values) {
      fields.address.dispose();
      fields.note.dispose();
      fields.addressFocus.dispose();
      fields.noteFocus.dispose();
    }
    super.dispose();
  }

  int? get _pricePesewas => parseGhsToPesewas(_price.text);

  bool get _stepValid => switch (_step) {
        0 => _title.text.trim().length >= 3,
        1 => _draft.filledStops.isNotEmpty,
        _ => (_pricePesewas ?? 0) > 0,
      };

  void _setType(String type) {
    // Move the suggested price with the type unless the customer typed their own.
    final untouched = _price.text == pesewasToInput(suggestedPricePesewas[_draft.errandType]!);
    _draft.errandType = type;
    if (untouched) _price.text = pesewasToInput(suggestedPricePesewas[type]!);
    _sync();
  }

  Future<void> _post() async {
    setState(() {
      _busy = true;
      _error = null;
      _shortfall = null;
      _stopErrorId = null;
    });
    // The API numbers stops by their position in what was sent.
    final sent = _draft.filledStops;
    try {
      final json = await ref.read(apiProvider).post('/errands/', _draft.toRequest());
      final errand = Errand.fromJson(json as Json);
      await DraftStore.rememberDropoff(sent.where((s) => s.kind == 'dropoff').lastOrNull?.address.trim() ?? '');
      await DraftStore.clear();
      invalidateErrandData(ref);
      if (mounted) Navigator.of(context).pop(errand.id);
    } on ApiError catch (e) {
      if (!mounted) return;
      // "stops.2.address" belongs to the third stop sent: show it on that stop.
      final onStop = RegExp(r'^stops\.(\d+)\.').firstMatch(e.firstField ?? '');
      if (onStop != null) {
        _showStopError(sent[int.parse(onStop[1]!)], e.details.first['issue'] as String);
        return;
      }
      setState(() {
        _error = e.message;
        if (e.firstField == 'stops') _step = 1;
        if (e.code == 'insufficient_funds') {
          // The top up covers what is missing, and is never less than the smallest one allowed.
          final missing = (e.meta['shortfall_pesewas'] as num?)?.toInt() ?? 0;
          _shortfall = max(missing, ref.read(walletProvider).valueOrNull?.minDepositPesewas ?? 0);
        }
        if (e.firstField == 'price_pesewas') _step = 2;
      });
    } catch (e) {
      if (mounted) setState(() => _error = errorMessage(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _topUpAndPost() async {
    final paid = await showTopUpSheet(context, initialPesewas: _shortfall);
    // Money landed: finish what the customer started without another tap.
    if (paid && mounted) await _post();
  }

  @override
  Widget build(BuildContext context) {
    // Also keeps the wallet loaded for _post, which reads the smallest top up from it.
    final paused = ref.watch(walletProvider).valueOrNull?.errandsPaused;
    final c = TsumiColors.of(context);
    const titles = ['What do you need?', 'Where should we go?', 'Set your price'];
    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SheetHeader(
          title: titles[_step],
          description: 'Step ${_step + 1} of 3',
          leading: _step == 0
              ? null
              : IconButton(
                  tooltip: 'Previous step',
                  icon: const Icon(TsumiIcons.back),
                  onPressed: () => setState(() => _step--),
                ),
        ),
        Row(
          children: [
            for (var i = 0; i < 3; i++)
              Expanded(
                child: AnimatedContainer(
                  duration: const Duration(milliseconds: 250),
                  height: 4,
                  margin: EdgeInsets.only(right: i < 2 ? 6 : 0),
                  decoration: BoxDecoration(
                    color: i <= _step ? c.primary : c.muted,
                    borderRadius: BorderRadius.circular(4),
                  ),
                ),
              ),
          ],
        ),
        const SizedBox(height: 20),
        if (paused != null)
          Container(
            margin: const EdgeInsets.only(bottom: 16),
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(color: c.muted, borderRadius: BorderRadius.circular(16)),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Icon(TsumiIcons.clock, size: 20),
                const SizedBox(width: 10),
                Expanded(child: Text(paused)),
              ],
            ),
          ),
        AnimatedSwitcher(
          duration: const Duration(milliseconds: 220),
          child: KeyedSubtree(key: ValueKey(_step), child: _stepBody(c)),
        ),
        if (_error != null)
          Container(
            margin: const EdgeInsets.only(top: 16),
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(16),
              border: Border.all(color: c.destructive.withAlpha(100)),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(_error!, style: TextStyle(color: c.destructive)),
                if (_shortfall != null) ...[
                  const SizedBox(height: 10),
                  TsumiButton(
                    small: true,
                    label: 'Top up ${formatGhs(_shortfall!)} and post',
                    icon: TsumiIcons.plus,
                    onPressed: _topUpAndPost,
                  ),
                ],
              ],
            ),
          ),
        const SizedBox(height: 20),
        if (_step < 2)
          TsumiButton(label: 'Continue', onPressed: _stepValid && paused == null ? _continue : null)
        else
          TsumiButton(
            label: _pricePesewas != null && _pricePesewas! > 0 ? 'Post errand for ${formatGhs(_pricePesewas!)}' : 'Post errand',
            busy: _busy,
            onPressed: _stepValid && paused == null ? _post : null,
          ),
      ],
    );
  }

  Widget _stepBody(TsumiColors c) {
    switch (_step) {
      case 0:
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            ChoicePills<String>(
              options: [for (final t in errandTypes) Choice(t.value, t.label, icon: t.icon)],
              value: _draft.errandType,
              onChanged: _setType,
            ),
            const SizedBox(height: 16),
            TsumiField(
              controller: _title,
              maxLength: 200,
              textCapitalization: TextCapitalization.sentences,
              label: 'Short title',
              hint: _titleHints[_draft.errandType],
            ),
            const SizedBox(height: 8),
            SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: Row(
                children: [
                  for (final t in _titleSuggestions[_draft.errandType]!)
                    Padding(
                      padding: const EdgeInsets.only(right: 8),
                      child: ActionChip(label: Text(t), onPressed: () => _title.text = t),
                    ),
                ],
              ),
            ),
            const SizedBox(height: 12),
            TsumiField(
              controller: _notes,
              minLines: 3,
              maxLines: 5,
              textCapitalization: TextCapitalization.sentences,
              label: 'Details for your runner (optional)',
              hint: 'Item list, who to ask for, gate colour...',
            ),
          ],
        );
      case 1:
        final pickupNeeded = _draft.errandType == 'delivery' || _draft.errandType == 'pickup';
        // Two stops look like a plain pickup and drop-off form; more get numbers and route controls.
        final many = _draft.stops.length > 2;
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            for (final (i, stop) in _draft.stops.indexed)
              Padding(
                key: ValueKey(stop.id),
                padding: const EdgeInsets.only(bottom: 12),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    if (many)
                      Row(
                        children: [
                          Expanded(child: Text('Stop ${i + 1}', style: const TextStyle(fontWeight: FontWeight.w700))),
                          IconButton(
                            tooltip: 'Move stop ${i + 1} up',
                            icon: const Icon(TsumiIcons.up),
                            onPressed: i == 0 ? null : () => _moveStop(i, -1),
                          ),
                          IconButton(
                            tooltip: 'Move stop ${i + 1} down',
                            icon: const Icon(TsumiIcons.down),
                            onPressed: i == _draft.stops.length - 1 ? null : () => _moveStop(i, 1),
                          ),
                          IconButton(
                            tooltip: 'Remove stop ${i + 1}',
                            icon: const Icon(TsumiIcons.close),
                            onPressed: () => _removeStop(stop),
                          ),
                        ],
                      ),
                    if (stop.added) ...[
                      ChoicePills<String>(
                        options: const [Choice('pickup', 'Pickup'), Choice('dropoff', 'Drop-off')],
                        value: stop.kind,
                        onChanged: (kind) {
                          stop.kind = kind;
                          _sync();
                        },
                      ),
                      const SizedBox(height: 10),
                    ],
                    TsumiField(
                      controller: _stopFields[stop.id]!.address,
                      focusNode: _stopFields[stop.id]!.addressFocus,
                      maxLength: 500,
                      textCapitalization: TextCapitalization.words,
                      label: stop.kind == 'dropoff'
                          ? 'Drop-off'
                          : pickupNeeded || many || stop.added
                              ? 'Pickup'
                              : 'Pickup (optional)',
                      hint: stop.kind == 'pickup' ? 'e.g. Osu, Oxford Street' : 'e.g. East Legon, American House',
                      error: _stopErrorId == stop.id ? _stopError : null,
                      prefix: Center(widthFactor: 1, child: StopMark(isPickup: stop.kind == 'pickup')),
                      suffix: stop.note.isNotEmpty || _openNotes.contains(stop.id)
                          ? null
                          : IconButton(
                              tooltip: 'Add a note for stop ${i + 1}',
                              icon: const Icon(TsumiIcons.addNote),
                              onPressed: () {
                                setState(() => _openNotes.add(stop.id));
                                WidgetsBinding.instance
                                    .addPostFrameCallback((_) => _stopFields[stop.id]?.noteFocus.requestFocus());
                              },
                            ),
                    ),
                    if (stop.note.isNotEmpty || _openNotes.contains(stop.id)) ...[
                      const SizedBox(height: 8),
                      TsumiField(
                        controller: _stopFields[stop.id]!.note,
                        focusNode: _stopFields[stop.id]!.noteFocus,
                        maxLength: 255,
                        textCapitalization: TextCapitalization.sentences,
                        label: 'Note for stop ${i + 1} (optional)',
                        hint: 'Who to ask for, gate colour...',
                      ),
                    ],
                  ],
                ),
              ),
            if (_draft.stops.length < maxStops)
              TsumiButton(
                label: 'Add a stop',
                icon: TsumiIcons.plus,
                small: true,
                variant: TsumiButtonVariant.outline,
                onPressed: _addStop,
              )
            else
              Text("That's the most stops one errand can have ($maxStops).", style: TextStyle(color: c.mutedForeground)),
          ],
        );
      default:
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            AmountField(controller: _price, presetsPesewas: const [2000, 3000, 5000, 8000]),
            const SizedBox(height: 16),
            Container(
              padding: const EdgeInsets.all(14),
              decoration: BoxDecoration(color: c.muted, borderRadius: BorderRadius.circular(16)),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Icon(TsumiIcons.safe, color: c.brand),
                  const SizedBox(width: 10),
                  const Expanded(
                    child: Text(
                      'Protected by TsumiSafe. We hold the money and only pay the runner after you confirm the errand is done.',
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 12),
            TsumiCard(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(_title.text, style: const TextStyle(fontWeight: FontWeight.w600)),
                  for (final (i, s) in _draft.filledStops.indexed)
                    Padding(
                      padding: const EdgeInsets.only(top: 4),
                      child: Text(
                        '${i + 1}. ${s.kind == 'pickup' ? 'Pickup' : 'Drop-off'}: ${s.address.trim()}'
                        '${s.note.trim().isEmpty ? '' : ' (${s.note.trim()})'}',
                        style: TextStyle(color: c.mutedForeground),
                      ),
                    ),
                ],
              ),
            ),
          ],
        );
    }
  }
}
